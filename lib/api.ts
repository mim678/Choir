import {exportArchive} from './archive-data.mjs';
import {accessFor,canView,commandAllowed,permissionsAt,visibleState,availableFrom} from './permissions.mjs';
import {choirAnalytics} from './choir-analytics.mjs';
type Database={batch:(statements:any[])=>Promise<any[]>;prepare:(sql:string)=>{bind:(...args:any[])=>any;first:<T>()=>Promise<T|null>;all:()=>Promise<any>;run:()=>Promise<any>}};
import { initial, applyCommand, statistics, publicReport, DomainError, uuid, today } from './domain.mjs';
import {accountSongTitles,rememberSongTitles,savedSongTitles,replacedSongTitles} from './song-dictionary.mjs';
import {accountSingingTitles,rememberSingingTitles,savedSingingTitles} from './singing-dictionary.mjs';
const response=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
type Row={id:string;owner:string;state:string;revision:number};
export async function handleApi(req:Request,db:Database,getUser:()=>Promise<{userId:string}|null>){try{
 if(!db)return response({error:'Хранилище пока недоступно'},503);
 const url=new URL(req.url),path=url.pathname.slice(5).split('/');
 if(req.method!=='GET'){const origin=req.headers.get('origin');if(origin&&origin!==url.origin)return response({error:'Недопустимый источник запроса'},403);if(Number(req.headers.get('content-length')||0)>1900000)return response({error:'Файл слишком большой'},413);}
 if(path[0]==='public'&&req.method==='GET'){
  const token=path[1];if(!token||token.length<60)return response({error:'Ссылка недействительна'},404);
  const row=await db.prepare("SELECT * FROM choirs WHERE json_extract(state,'$.share.token')=? AND json_extract(state,'$.share.enabled')=1").bind(token).first();if(!row)return response({error:'Ссылка отключена или заменена'},404);
  const s=JSON.parse(row.state);const end=url.searchParams.get('to')||today(s.timezone),start=url.searchParams.get('from')||end.slice(0,4)+'-01-01';
  return response(publicReport(s,start,end));
 }
 const user=await getUser();if(!user)return response({error:'Войдите в кабинет дирижёра'},401);
 const expectedAccount=req.headers.get('x-choir-account');if(expectedAccount&&expectedAccount!==user.userId)return response({error:'Аккаунт изменился. Обновите страницу.'},401);
 if(path[0]==='me')return response({id:user.userId});
 if(path[0]==='choirs'&&!path[1]){
  if(req.method==='GET'){const rows=await db.prepare("SELECT id,owner,json_extract(state,'$.name') AS name FROM choirs WHERE owner=? OR EXISTS(SELECT 1 FROM json_each(choirs.state,'$.editors') WHERE value=?) ORDER BY created_at").bind(user.userId,user.userId).all();return response({choirs:rows.results});}
  if(req.method==='POST'){const p=await req.json() as any;const count=await db.prepare('SELECT COUNT(*) AS n FROM choirs WHERE owner=?').bind(user.userId).first();if((count?.n||0)>=30)return response({error:'Лимит: 30 коллективов на дирижёра'},400);const s=initial(p.name,p.timezone),id=uuid();await db.prepare('INSERT INTO choirs(id,owner,state,created_at) VALUES(?,?,?,?)').bind(id,user.userId,JSON.stringify(s),new Date().toISOString()).run();return response({id},201);}
 }
 if(path[0]==='join'&&req.method==='POST'){
  const p=await req.json() as any;if(typeof p.token!=='string'||p.token.length<60)return response({error:'Приглашение недействительно'},404);
  const row=await db.prepare("SELECT * FROM choirs WHERE json_extract(state,'$.invite')=?").bind(p.token).first();if(!row)return response({error:'Приглашение отозвано'},404);const s=JSON.parse(row.state);if(row.owner===user.userId||s.editors.includes(user.userId))return response({id:row.id});if(s.editors.length>=20)return response({error:'Лимит помощников'},400);s.editors.push(user.userId);s.editorPermissions={...s.editorPermissions,[user.userId]:s.invitePermissions||permissionsAt('view')};s.editorLabels={...s.editorLabels,[user.userId]:s.inviteLabel||''};s.invite=null;const changed=await db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').bind(JSON.stringify(s),row.id,row.revision).run();if(!changed.meta.changes)return response({error:'Данные изменились. Повторите вступление.'},409);return response({id:row.id});
 }
 if(path[0]==='choirs'&&path[1]){
  const row=await db.prepare('SELECT * FROM choirs WHERE id=?').bind(path[1]).first();if(!row)return response({error:'Коллектив не найден'},404);const s=JSON.parse(row.state),owner=row.owner===user.userId;if(!owner&&!s.editors.includes(user.userId))return response({error:'Нет доступа к коллективу'},403);
  const access=accessFor(s,user.userId,owner);
  if(req.method==='GET'){
   if(path[2]==='stats'){
    if(!canView(access,'statistics'))return response({error:'Нет доступа к статистике'},403);
    const end=url.searchParams.get('to')||today(s.timezone),stats=statistics(s,url.searchParams.get('from')||end.slice(0,4)+'-01-01',end);
    const source={...s};if(!canView(access,'repertoire'))delete source.repertoire;if(!canView(access,'singing'))delete source.singing;
    return response({...stats,analytics:choirAnalytics(source,stats)});
   }
   if(path[2]==='export'){const to=url.searchParams.get('to')||today(s.timezone),from=url.searchParams.get('from')||to.slice(0,4)+'-01-01';return response(exportArchive(s,{access,owner,revision:row.revision,from,to,songTitles:canView(access,'repertoire')?await accountSongTitles(db,user.userId):[],singingTitles:canView(access,'singing')?await accountSingingTitles(db,user.userId):[]}));}
   if(path[2])return response({error:'Не найдено'},404);
   return response({id:row.id,revision:row.revision,owner,access,availableFrom:availableFrom(s,access,today(s.timezone)),state:visibleState(s,access,owner),songTitles:canView(access,'repertoire')?await accountSongTitles(db,user.userId):[],singingTitles:canView(access,'singing')?await accountSingingTitles(db,user.userId):[]});
  }
  if(req.method==='POST'&&path[2]==='command'){
   const raw=await req.text();if(raw.length>1900000)return response({error:'Файл слишком большой'},413);const cmd=JSON.parse(raw);
   if(!commandAllowed(s,cmd.type,cmd.payload||{},user.userId,owner))return response({error:'Нет права редактирования этого раздела. Обратитесь к владельцу хора.'},403);
   if(s.applied.includes(cmd.id))return response({ok:true,revision:row.revision});
   if(cmd.revision!==row.revision)return response({error:'Данные обновились. Повторите действие.',retry:true},409);
   const next=applyCommand(s,cmd,user.userId,owner),serialized=JSON.stringify(next),titles=savedSongTitles(cmd,next);
   const update=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').bind(serialized,row.id,row.revision);
   const replaced=await replacedSongTitles(db,user.userId,cmd);
   const singingTitles=savedSingingTitles(cmd,next),writes=[update];
   if(titles.length)writes.push(rememberSongTitles(db,user.userId,titles,row.id,row.revision+1,serialized,replaced));
   if(singingTitles.length)writes.push(rememberSingingTitles(db,user.userId,singingTitles,row.id,row.revision+1,serialized));
   const changed=writes.length>1?(await db.batch(writes))[0]:await update.run();
   if(!changed.meta.changes)return response({error:'Данные обновились. Повторите действие.',retry:true},409);return response({ok:true,revision:row.revision+1});
  }
 }
 return response({error:'Не найдено'},404);
 }catch(e){if(e instanceof DomainError)return response({error:e.message},e.status);if(e instanceof SyntaxError)return response({error:'Некорректный JSON'},400);console.error('choir-api',e instanceof Error?e.message:'unknown');return response({error:'Не удалось выполнить запрос. Попробуйте ещё раз.'},500);}}
