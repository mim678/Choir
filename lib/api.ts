import {ownedCollectives,assistantDirectory,acceptInvitation,saveAssistant,checkGrants,checkPausedGrants} from './assistant-collectives.mjs';
import {deleteCollective} from './delete-collective.mjs';
import {exportArchive} from './archive-data.mjs';
import {accessFor,canView,commandAllowed,hasAccess,visibleState,availableFrom} from './permissions.mjs';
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
  if(req.method==='GET'){
   const rows=await db.prepare("SELECT id,owner,revision,state->>'$.name' AS name,state->'$.editorPermissions' AS permissions FROM choirs WHERE owner=? OR EXISTS(SELECT 1 FROM json_each(choirs.state,'$.editors') WHERE value=?) ORDER BY created_at").bind(user.userId,user.userId).all();
   const choirs=rows.results.filter((row:any)=>row.owner===user.userId||hasAccess(accessFor({editorPermissions:JSON.parse(row.permissions)},user.userId)));
   return response({choirs:choirs.map(({id,name,owner,revision}:any)=>({id,name,owner,revision}))});
  }
  if(req.method==='POST'){
   const input=await req.json() as {name?:string;timezone?:string;collectiveType?:string}|null;
   const {name,timezone,collectiveType=''}=input ?? {};
   const count=await db.prepare('SELECT COUNT(*) AS n FROM choirs WHERE owner=?').bind(user.userId).first();
   if((count?.n||0)>=30)return response({error:'Лимит: 30 коллективов на дирижёра'},400);
   const s=initial(name,timezone,collectiveType),id=uuid();
   await db.prepare('INSERT INTO choirs(id,owner,state,created_at) VALUES(?,?,?,?)').bind(id,user.userId,JSON.stringify(s),new Date().toISOString()).run();
   return response({id},201);
  }
 }
 if(path[0]==='join'&&req.method==='POST'){
  const p=await req.json() as any;if(typeof p.token!=='string'||p.token.length<60)return response({error:'Приглашение недействительно'},404);
  for(let attempt=0;attempt<3;attempt++){
   const row=await db.prepare("SELECT id,owner,revision FROM choirs WHERE json_extract(state,'$.invite')=?").bind(p.token).first()
    ||await db.prepare("SELECT id,owner,revision FROM choirs WHERE EXISTS(SELECT 1 FROM json_each(choirs.state,'$.pendingInvites') WHERE key=?)").bind(p.token).first();
   if(!row)return response({error:'Приглашение отозвано'},404);
   try{return response(await acceptInvitation(db,row,p.token,user.userId))}
   catch(error){if(!(error instanceof DomainError)||error.status!==409||attempt===2)throw error}
  }
 }
 if(path[0]==='choirs'&&path[1]){
  const row=await db.prepare('SELECT * FROM choirs WHERE id=?').bind(path[1]).first();if(!row)return response({error:'Коллектив не найден'},404);const s=JSON.parse(row.state),owner=row.owner===user.userId;if(!owner&&!s.editors.includes(user.userId))return response({error:'Нет доступа к коллективу'},403);
  const access=accessFor(s,user.userId,owner);
  if(!owner&&!hasAccess(access))return response({error:'Нет доступа к коллективу'},403);
  if(req.method==='DELETE'&&path.length===2){
   if(!owner)return response({error:'Нет доступа к настройкам'},403);
   const input=await req.json() as {confirmed?:boolean;revision?:number}|null;
   if(input?.confirmed!==true||!Number.isSafeInteger(input.revision))return response({error:'Некорректный запрос'},400);
   if(input.revision!==row.revision||!await deleteCollective(db,row.id,user.userId,row.revision))
    return response({error:'Данные обновились. Повторите действие.'},409);
   return response({ok:true});
  }
  if(path[2]==='assistants'&&path.length===3){
   if(!owner)return response({error:'Нет доступа к настройкам'},403);
   const rows=await ownedCollectives(db,user.userId);
   if(req.method==='GET')return response(assistantDirectory(rows,row.id));
   if(req.method==='POST')return response(await saveAssistant(db,user.userId,rows,await req.json(),row.id));
  }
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
   const hasGrantTargets=cmd.type==='invite'&&cmd.payload?.enabled&&(cmd.payload.collectives!==undefined||cmd.payload.pausedGrants!==undefined);
   if(hasGrantTargets){
    const rows=await ownedCollectives(db,user.userId);
    checkGrants(cmd.payload.collectives,rows);checkPausedGrants(cmd.payload.pausedGrants,cmd.payload.collectives,rows);
    if(!Object.values(cmd.payload.collectives).some(hasAccess))return response({error:'Выберите хотя бы один коллектив'},400);
   }
   const next=applyCommand(s,cmd,user.userId,owner,row.id),serialized=JSON.stringify(next),titles=savedSongTitles(cmd,next);
   // A selected collective can disappear after checkGrants and before the save.
   const grantGuard=hasGrantTargets?' AND NOT EXISTS (SELECT 1 FROM json_each(?) target WHERE NOT EXISTS (SELECT 1 FROM choirs c WHERE c.id=target.value AND c.owner=?))':'';
   const grantArgs=hasGrantTargets?[JSON.stringify([...Object.keys(cmd.payload.collectives),...Object.keys(cmd.payload.pausedGrants||{})]),user.userId]:[];
   const update=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?'+grantGuard).bind(serialized,row.id,row.revision,...grantArgs);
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
