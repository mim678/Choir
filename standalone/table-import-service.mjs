import {randomUUID,randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {applyTablePlan,importContext,IMPORT_CATEGORIES} from '../dist-local/table-import.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const parseJSON=body=>{try{return JSON.parse(body.toString())}catch{fail('Некорректный запрос')}};
const hash=s=>createHash('sha256').update(s).digest('hex');
const safeToken=(a,b)=>!!b&&timingSafeEqual(Buffer.from(hash(a||'')),Buffer.from(hash(b)));
const str=(s,max,required=false)=>{if(typeof s!=='string'||s.length>max||required&&!s.trim())fail('Проверьте текст поля.');return s.trim()};
const id=v=>{if(typeof v!=='string'||! /^[a-zA-Z0-9_-]{8,100}$/.test(v))fail('Некорректный идентификатор запроса');return v};
const DAY=86400000;
export async function parseTable(body,ext){return new Promise((resolve,reject)=>{
 const child=spawn('python3',['standalone/parse-table.py',ext],{stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH,PYTHONIOENCODING:'utf-8'}});
 let out='',settled=false;const finish=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(value)};
 const timer=setTimeout(()=>{child.kill('SIGKILL');finish(Error('Таблица слишком сложная. Сохраните нужные листы отдельным XLSX.'))},30000);
 child.on('error',()=>finish(Error('Обработка таблиц временно недоступна. Повторите загрузку позже.')));
 child.stdout.on('data',chunk=>{out+=chunk;if(out.length>1500000){child.kill('SIGKILL');finish(Error('Таблица содержит слишком много текста.'))}});
 child.on('close',code=>{let parsed;try{parsed=JSON.parse(out)}catch{}if(code||parsed?.error||!parsed?.sheets)return finish(Error(parsed?.error||'Не удалось прочитать файл таблицы.'));finish(null,parsed)});
 child.stdin.on('error',()=>{});child.stdin.end(body);
})}
export function createTableImports({db,current,workerToken,send,origin,now=Date.now,parser=parseTable}){
 db.exec(`CREATE TABLE IF NOT EXISTS table_import_jobs(
 id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),choir_id TEXT NOT NULL REFERENCES choirs(id),
 categories TEXT NOT NULL,status TEXT NOT NULL,messages TEXT NOT NULL,counts TEXT NOT NULL DEFAULT '{}',
 round INTEGER NOT NULL DEFAULT 1,attempts INTEGER NOT NULL DEFAULT 0,lease TEXT,lease_until INTEGER,
 started_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,error TEXT NOT NULL DEFAULT '');
 CREATE INDEX IF NOT EXISTS table_import_queue ON table_import_jobs(status,created_at);
 CREATE TABLE IF NOT EXISTS table_import_uploads(
 id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),choir_id TEXT NOT NULL REFERENCES choirs(id),job_id TEXT REFERENCES table_import_jobs(id),
 name TEXT NOT NULL,size INTEGER NOT NULL,hash TEXT NOT NULL,parsed TEXT,data BLOB,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS table_import_upload_owner ON table_import_uploads(account_id,job_id);
 CREATE TABLE IF NOT EXISTS table_import_receipts(choir_id TEXT NOT NULL,receipt TEXT NOT NULL,job_id TEXT NOT NULL,PRIMARY KEY(choir_id,receipt));
 CREATE TABLE IF NOT EXISTS table_import_notifications(
 id TEXT PRIMARY KEY,account_id TEXT NOT NULL,choir_id TEXT NOT NULL,job_id TEXT NOT NULL,round INTEGER NOT NULL,
 title TEXT NOT NULL,body TEXT NOT NULL,created_at INTEGER NOT NULL,read_at INTEGER,chat_id TEXT,sent_at INTEGER,attempts INTEGER NOT NULL DEFAULT 0,next_attempt_at INTEGER NOT NULL DEFAULT 0,
 UNIQUE(job_id,round));
 CREATE TABLE IF NOT EXISTS table_import_worker(id INTEGER PRIMARY KEY CHECK(id=1),heartbeat INTEGER NOT NULL);
 CREATE TRIGGER IF NOT EXISTS delete_collective_imports BEFORE DELETE ON choirs BEGIN
  DELETE FROM table_import_uploads WHERE choir_id=OLD.id;
  DELETE FROM table_import_notifications WHERE choir_id=OLD.id;
  DELETE FROM table_import_receipts WHERE choir_id=OLD.id;
  DELETE FROM table_import_jobs WHERE choir_id=OLD.id;
 END;`);
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
 const owner=(user,choirId)=>{const row=db.prepare('SELECT * FROM choirs WHERE id=? AND owner=?').get(choirId,user);if(!row)fail('Импорт доступен только владельцу этого хора.',403);return row};
 const ownedJob=(user,jobId)=>{const row=db.prepare('SELECT * FROM table_import_jobs WHERE id=? AND account_id=?').get(jobId,user);if(!row)fail('Запрос не найден.',404);owner(user,row.choir_id);return row};
 const languageFor=id=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_preferences'").get()?db.prepare('SELECT language FROM account_preferences WHERE account_id=?').get(id)?.language||'ru':'ru';
 const filesFor=job=>db.prepare('SELECT id,name,size,hash,parsed FROM table_import_uploads WHERE job_id=? ORDER BY created_at,id').all(job.id).map(f=>({...f,parsed:f.parsed?JSON.parse(f.parsed):null}));
 const publicFile=f=>({id:f.id,name:f.name,size:f.size,available:!!f.parsed,cellCount:f.parsed?(typeof f.parsed==='string'?JSON.parse(f.parsed):f.parsed).cellCount:0});
 const publicJob=j=>({id:j.id,choirId:j.choir_id,categories:JSON.parse(j.categories),status:j.status,messages:JSON.parse(j.messages),counts:JSON.parse(j.counts),round:j.round,createdAt:j.created_at,updatedAt:j.updated_at,error:j.error,files:db.prepare('SELECT id,name,size,parsed IS NOT NULL AS available FROM table_import_uploads WHERE job_id=? ORDER BY created_at,id').all(j.id).map(f=>({...f,available:!!f.available}))});
 function hasLinkTable(){return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='telegram_links'").get()}
 function notice(job,body){const title=job.status==='awaiting_reply'?'Импорт: нужны уточнения':job.status==='failed'?'Импорт приостановлен':'Импорт завершён';
  const chat=hasLinkTable()?db.prepare('SELECT chat_id FROM telegram_links WHERE account_id=?').get(job.account_id)?.chat_id:null;
  db.prepare('INSERT OR IGNORE INTO table_import_notifications(id,account_id,choir_id,job_id,round,title,body,created_at,chat_id) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),job.account_id,job.choir_id,job.id,job.round,title,body,now(),chat||null);
 }
 function maintain(){
  transaction(()=>{
   for(const j of db.prepare("SELECT * FROM table_import_jobs WHERE status='processing' AND (lease_until<? OR started_at<?)").all(now(),now()-35*60000)){
    if(j.attempts>=3){const error='Агент не закончил обработку. Уже добавленные данные сохранены. Нажмите «Повторить обработку».';db.prepare("UPDATE table_import_jobs SET status='failed',error=?,lease=NULL,lease_until=NULL,updated_at=? WHERE id=?").run(error,now(),j.id);notice({...j,status:'failed'},error)}
    else db.prepare("UPDATE table_import_jobs SET status='queued',lease=NULL,lease_until=NULL,updated_at=? WHERE id=?").run(now(),j.id);
   }
   db.prepare('DELETE FROM table_import_uploads WHERE job_id IS NULL AND created_at<?').run(now()-DAY);
   db.prepare(`UPDATE table_import_uploads SET data=NULL,parsed=NULL WHERE job_id IN
    (SELECT id FROM table_import_jobs WHERE (status IN ('completed','cancelled') AND updated_at<?) OR (status IN ('awaiting_reply','failed') AND updated_at<?))`).run(now()-30*DAY,now()-90*DAY);
  });
 }
 function claim(){maintain();db.prepare('INSERT INTO table_import_worker VALUES(1,?) ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat').run(now());
  return transaction(()=>{
   if(db.prepare("SELECT 1 FROM table_import_jobs WHERE status='processing'").get())return null;
   const j=db.prepare("SELECT * FROM table_import_jobs WHERE status='queued' ORDER BY updated_at LIMIT 1").get();if(!j)return null;
   const choir=owner(j.account_id,j.choir_id),files=filesFor(j);if(!files.length||files.some(f=>!f.parsed))fail('Исходные файлы недоступны.');
   const lease=randomBytes(32).toString('hex');db.prepare("UPDATE table_import_jobs SET status='processing',lease=?,lease_until=?,started_at=?,attempts=attempts+1,updated_at=? WHERE id=?").run(lease,now()+180000,now(),now(),j.id);
   const categories=JSON.parse(j.categories),language=languageFor(j.account_id);
   return {id:j.id,round:j.round,lease,language,categories,messages:JSON.parse(j.messages),counts:JSON.parse(j.counts),files,context:importContext(JSON.parse(choir.state),categories,language)};
  });
 }
 function active(payload){const j=db.prepare("SELECT * FROM table_import_jobs WHERE id=? AND status='processing' AND round=?").get(payload.id,payload.round);if(!j||!safeToken(payload.lease,j.lease)||j.lease_until<now())fail('Задание уже изменилось.',409);return j}
 async function internal(req,url,body){if(!url.pathname.startsWith('/internal/table-import/'))return null;if(req.method!=='POST')return json({error:'POST required'},405);
  if(!safeToken(String(req.headers.authorization||'').replace(/^Bearer /,''),workerToken))return json({error:'Forbidden'},403);
  try{const p=parseJSON(body),action=url.pathname.split('/').at(-1);
   if(action==='claim')return json({job:claim()});
   if(action==='heartbeat'){transaction(()=>{active(p);db.prepare('UPDATE table_import_jobs SET lease_until=? WHERE id=?').run(now()+180000,p.id);db.prepare('INSERT INTO table_import_worker VALUES(1,?) ON CONFLICT(id) DO UPDATE SET heartbeat=excluded.heartbeat').run(now())});return json({ok:true});}
   if(action==='result')return json(transaction(()=>{
    const j=active(p),choir=owner(j.account_id,j.choir_id),files=filesFor(j),messages=JSON.parse(j.messages),receipts=new Set(db.prepare('SELECT receipt FROM table_import_receipts WHERE choir_id=?').all(j.choir_id).map(r=>r.receipt));
    const result=applyTablePlan(JSON.parse(choir.state),p.plan,{files,categories:JSON.parse(j.categories),receipts,actor:j.account_id,jobId:j.id,language:languageFor(j.account_id),userText:messages.filter(m=>m.role==='user').map(m=>m.text).join('\n')});
    if(result.changed){const changed=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND owner=? AND revision=?').run(JSON.stringify(result.state),choir.id,j.account_id,choir.revision);if(changed.changes!==1)fail('Данные изменились. Повторите обработку.',409);}
    for(const receipt of result.receipts)db.prepare('INSERT OR IGNORE INTO table_import_receipts VALUES(?,?,?)').run(j.choir_id,receipt,j.id);
    const counts=JSON.parse(j.counts);for(const [k,n]of Object.entries(result.counts))counts[k]=(counts[k]||0)+n;
    messages.push({id:randomUUID(),role:'assistant',text:result.report,at:now(),counts:result.counts});const status=result.questions.length?'awaiting_reply':'completed';
    db.prepare('UPDATE table_import_jobs SET status=?,messages=?,counts=?,lease=NULL,lease_until=NULL,error=\'\',updated_at=? WHERE id=?').run(status,JSON.stringify(messages),JSON.stringify(counts),now(),j.id);
    notice({...j,status},result.report);return {ok:true,status,counts:result.counts};
   }));
   if(action==='failure'){transaction(()=>{const j=active(p),error='Не удалось завершить обработку. Уже добавленные данные сохранены. Повторите попытку через несколько минут.';db.prepare("UPDATE table_import_jobs SET status='failed',error=?,lease=NULL,lease_until=NULL,updated_at=? WHERE id=?").run(error,now(),j.id);notice({...j,status:'failed'},error)});return json({ok:true});}
   return json({error:'Not found'},404);
  }catch(e){return json({error:e.status?e.message:'Не удалось обработать ответ агента.'},e.status||400)}
 }
 let parsing=0;
 async function route(req,url,body){if(!url.pathname.startsWith('/api/table-import'))return null;try{
  const user=current(req)?.userId;if(!user)fail('Войдите в аккаунт.',401);const suffix=url.pathname.slice('/api/table-import'.length);
  if(req.headers['x-choir-account']&&req.headers['x-choir-account']!==user)fail('Аккаунт изменился. Обновите страницу.',401);
  if(suffix==='/notifications'&&req.method==='GET')return json({notifications:db.prepare(`SELECT n.id,n.choir_id AS choirId,n.job_id AS jobId,n.title,n.body,n.created_at AS createdAt,n.read_at AS readAt FROM table_import_notifications n JOIN choirs c ON c.id=n.choir_id AND c.owner=n.account_id WHERE n.account_id=? ORDER BY n.created_at DESC LIMIT 30`).all(user)});
  if(suffix==='/notifications/read'&&req.method==='POST'){const p=parseJSON(body);db.prepare('UPDATE table_import_notifications SET read_at=? WHERE account_id=? AND job_id=? AND read_at IS NULL').run(now(),user,id(p.jobId));return json({ok:true})}
  if(suffix===''&&req.method==='GET'){
   const choirId=url.searchParams.get('choir');owner(user,choirId);
   const jobs=db.prepare("SELECT * FROM table_import_jobs WHERE account_id=? AND choir_id=? ORDER BY status IN ('queued','processing','awaiting_reply','failed') DESC,created_at DESC LIMIT 50").all(user,choirId);const selected=url.searchParams.get('job');if(selected&&!jobs.some(j=>j.id===selected)){const j=ownedJob(user,selected);if(j.choir_id!==choirId)fail('Запрос относится к другому хору.',404);jobs.push(j);}
   return json({jobs:jobs.map(publicJob),uploads:db.prepare('SELECT id,name,size,parsed FROM table_import_uploads WHERE account_id=? AND choir_id=? AND job_id IS NULL AND created_at>? ORDER BY created_at').all(user,choirId,now()-DAY).map(publicFile),workerOnline:!!workerToken&&(db.prepare('SELECT heartbeat FROM table_import_worker WHERE id=1').get()?.heartbeat||0)>now()-180000,telegramLinked:hasLinkTable()&&!!db.prepare('SELECT 1 FROM telegram_links WHERE account_id=?').get(user)});
  }
  if(suffix==='/uploads'&&req.method==='POST'){
   const choirId=url.searchParams.get('choir');owner(user,choirId);const name=str(url.searchParams.get('name'),200,true).replace(/[\x00-\x1f\x7f/\\]/g,'_'),ext=name.toLowerCase().match(/\.[^.]+$/)?.[0];
   if(!['.xlsx','.csv','.tsv'].includes(ext))fail('Поддерживаются XLSX, CSV и TSV. Старый XLS пересохраните в XLSX.');
   if(!body.length||body.length>10*1024*1024)fail('Файл должен быть от 1 байта до 10 МБ.',413);
   if(ext==='.xlsx'&&body.subarray(0,2).toString()!=='PK')fail('Это не XLSX. Пересохраните файл через Excel или Google Таблицы.');
   maintain();
   const capacity=()=>{const c=db.prepare('SELECT count(*) AS n,coalesce(sum(size),0) AS bytes FROM table_import_uploads WHERE account_id=? AND data IS NOT NULL').get(user);if(c.n>=30||c.bytes+body.length>50*1024*1024)fail('Достигнут лимит загруженных файлов (50 МБ). Удалите ненужные файлы из черновика.',429);const drafts=db.prepare('SELECT count(*) AS n FROM table_import_uploads WHERE account_id=? AND choir_id=? AND job_id IS NULL').get(user,choirId);if(drafts.n>=5)fail('Не более 5 файлов в одном запросе.');};capacity();
   if(parsing>=2)fail('Другие таблицы сейчас загружаются. Повторите через несколько секунд.',429);
   parsing++;let parsed;try{parsed=await parser(body,ext)}catch(e){fail(e.message)}finally{parsing--;}owner(user,choirId);capacity();
   const upload={id:randomUUID(),name,size:body.length,parsed};db.prepare('INSERT INTO table_import_uploads(id,account_id,choir_id,name,size,hash,parsed,data,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(upload.id,user,choirId,name,body.length,hash(body),JSON.stringify(parsed),body,now());return json({file:publicFile(upload)},201);
  }
  if(suffix==='/uploads/delete'&&req.method==='POST'){const p=parseJSON(body);db.prepare('DELETE FROM table_import_uploads WHERE id=? AND account_id=? AND job_id IS NULL').run(id(p.id),user);return json({ok:true});}
  if(suffix==='/jobs'&&req.method==='POST')return json(transaction(()=>{
   if(!workerToken)fail('Импорт временно недоступен. Попробуйте позже.',503);
   const p=parseJSON(body);id(p.id);const existing=db.prepare('SELECT * FROM table_import_jobs WHERE id=? AND account_id=?').get(p.id,user);if(existing)return {job:publicJob(existing)};
   owner(user,p.choirId);const notes=str(p.notes,12000);
   if(!Array.isArray(p.categories)||!p.categories.length||p.categories.some(c=>!IMPORT_CATEGORIES.includes(c))||new Set(p.categories).size!==p.categories.length)fail('Выберите хотя бы один раздел.');
   if(!Array.isArray(p.uploadIds)||p.uploadIds.length<1||p.uploadIds.length>5||new Set(p.uploadIds).size!==p.uploadIds.length)fail('Загрузите от 1 до 5 файлов.');
   const uploads=p.uploadIds.map(uid=>db.prepare('SELECT * FROM table_import_uploads WHERE id=? AND account_id=? AND choir_id=? AND job_id IS NULL AND created_at>?').get(id(uid),user,p.choirId,now()-DAY));
   if(uploads.some(f=>!f))fail('Файл не найден или уже отправлен. Обновите страницу.');
   if(uploads.reduce((n,f)=>n+f.size,0)>20*1024*1024||uploads.reduce((n,f)=>n+f.parsed.length,0)>300000||uploads.reduce((n,f)=>n+JSON.parse(f.parsed).cellCount,0)>20000)fail('В одном запросе: до 20 МБ, 20 000 заполненных ячеек и 300 000 символов данных. Разделите таблицы на несколько запросов.');
   if(db.prepare("SELECT 1 FROM table_import_jobs WHERE account_id=? AND status IN ('queued','processing')").get(user))fail('Дождитесь завершения текущей обработки.',409);
   if(db.prepare('SELECT count(*) AS n FROM table_import_jobs WHERE account_id=? AND created_at>?').get(user,now()-DAY).n>=10)fail('Не более 10 запросов за 24 часа.',429);
   const messages=[{id:randomUUID(),role:'user',text:notes||'Перенесите данные в выбранные разделы.',at:now()}];
   db.prepare('INSERT INTO table_import_jobs(id,account_id,choir_id,categories,status,messages,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(p.id,user,p.choirId,JSON.stringify(p.categories),'queued',JSON.stringify(messages),now(),now());
   for(const upload of uploads)db.prepare('UPDATE table_import_uploads SET job_id=? WHERE id=?').run(p.id,upload.id);
   return {job:publicJob(ownedJob(user,p.id))};
  }),201);
  if(suffix==='/reply'&&req.method==='POST')return json(transaction(()=>{
   const p=parseJSON(body),j=ownedJob(user,id(p.jobId)),messages=JSON.parse(j.messages);id(p.id);if(messages.some(m=>m.id===p.id))return {job:publicJob(j)};
   if(!['awaiting_reply','failed'].includes(j.status)||p.round!==j.round)fail('Запрос уже обрабатывается или завершён. Обновите страницу.',409);
   if(!workerToken)fail('Обработка временно недоступна.',503);
   if(db.prepare("SELECT 1 FROM table_import_jobs WHERE account_id=? AND status IN ('queued','processing')").get(user))fail('Дождитесь завершения текущей обработки.',409);
   if(j.round>=20)fail('Достигнут лимит 20 уточнений. Создайте новый запрос.');
   if(filesFor(j).some(f=>!f.parsed))fail('Срок хранения файлов истёк. Создайте новый запрос и загрузите файлы заново.');
   const text=str(p.text,12000,j.status!=='failed');messages.push({id:p.id,role:'user',text:text||'Повторите обработку с учётом предыдущих ответов.',at:now()});
   if(JSON.stringify(messages).length>200000)fail('Переписка стала слишком большой. Начните новый запрос с нужными уточнениями.');
   db.prepare("UPDATE table_import_jobs SET status='queued',messages=?,round=round+1,attempts=0,error='',updated_at=? WHERE id=?").run(JSON.stringify(messages),now(),j.id);return {job:publicJob(ownedJob(user,j.id))};
  }));
  if(suffix==='/cancel'&&req.method==='POST')return json(transaction(()=>{const p=parseJSON(body),j=ownedJob(user,id(p.jobId));if(!['completed','cancelled'].includes(j.status))db.prepare("UPDATE table_import_jobs SET status='cancelled',lease=NULL,lease_until=NULL,updated_at=? WHERE id=?").run(now(),j.id);return {job:publicJob(ownedJob(user,j.id))}}));
  return json({error:'Запрос не найден.'},404);
 }catch(e){return json({error:e.status?e.message:'Не удалось сохранить запрос. Попробуйте ещё раз.'},e.status||500)}}
 let delivering=false;
 async function flush(){if(delivering||!send)return;delivering=true;try{
  const rows=db.prepare('SELECT * FROM table_import_notifications WHERE sent_at IS NULL AND chat_id IS NOT NULL AND attempts<8 AND next_attempt_at<=? ORDER BY created_at LIMIT 10').all(now());
  for(const n of rows){
   const currentChat=hasLinkTable()?db.prepare('SELECT l.chat_id FROM telegram_links l JOIN table_import_notifications pending ON pending.account_id=l.account_id WHERE pending.id=?').get(n.id)?.chat_id:null;
   if(currentChat!==n.chat_id){db.prepare('UPDATE table_import_notifications SET chat_id=NULL WHERE id=?').run(n.id);continue;}
   try{const link=`${origin}/?tab=imports&choir=${encodeURIComponent(n.choir_id)}&import=${encodeURIComponent(n.job_id)}`;
    const message=await send('sendMessage',{chat_id:n.chat_id,text:`${n.title}\n\n${n.body.length>2700?n.body.slice(0,2700)+'\n\nПолный ответ и все вопросы — на странице импорта.':n.body}`,reply_markup:{inline_keyboard:[[{text:'Открыть импорт',url:link}]]},link_preview_options:{is_disabled:true}});if(!Number.isSafeInteger(message?.message_id))throw Error('No receipt');
    db.prepare('UPDATE table_import_notifications SET sent_at=? WHERE id=?').run(now(),n.id);
   }catch(e){const delay=Math.max(30000*2**Math.min(n.attempts,7),(Number(e.retryAfter)||0)*1000);db.prepare('UPDATE table_import_notifications SET attempts=attempts+1,next_attempt_at=? WHERE id=?').run(now()+delay,n.id);if(e.apiCode===429)break;}
  }
 }finally{delivering=false}}
 function start(){const timer=setInterval(()=>{try{maintain()}catch{console.error('Table import maintenance unavailable')}void flush().catch(()=>console.error('Table import notification unavailable'))},10000);timer.unref();return ()=>clearInterval(timer)}
 return {route,internal,start,claim,flush,maintain};
}
