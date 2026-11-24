import {randomUUID,createHash} from 'node:crypto';
import {voiceToOgg} from './support-voice.mjs';
import {createSupportPush} from '../dist-local/support-push.mjs';
export const MAX_SUPPORT_FILE=20*1024*1024;
const USER_BYTES=200*1024*1024, TOTAL_BYTES=2*1024*1024*1024;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const cleanName=value=>String(value||'Файл').replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180)||'Файл';
const fingerprint=(text,files)=>createHash('sha256').update(JSON.stringify([text,files])).digest('hex');
export function safeMediaType(bytes){
 const b=Buffer.from(bytes);
 if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(/^GIF8[79]a$/.test(b.subarray(0,6).toString()))return 'image/gif';
 if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP')return 'image/webp';
 if(b.subarray(0,4).toString()==='OggS')return 'audio/ogg';
 if(b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WAVE')return 'audio/wav';
 if(b.subarray(0,3).toString()==='ID3'||b[0]===255&&(b[1]&224)===224)return 'audio/mpeg';
 if(b.subarray(4,8).toString()==='ftyp')return /^M4[AB]/.test(b.subarray(8,12).toString())?'audio/mp4':'video/mp4';
 if(b.subarray(0,4).equals(Buffer.from([26,69,223,163])))return 'video/webm';
 return 'application/octet-stream';
}
function telegramFile(message){
 if(message.voice)return {...message.voice,name:'Голосовое сообщение.ogg',kind:'voice'};
 if(message.audio)return {...message.audio,name:message.audio.file_name||'Аудио.mp3',kind:'audio'};
 if(message.video_note)return {...message.video_note,name:'Видеосообщение.mp4',kind:'video'};
 if(message.video)return {...message.video,name:message.video.file_name||'Видео.mp4',kind:'video'};
 if(message.animation)return {...message.animation,name:message.animation.file_name||'Анимация.mp4',kind:'video'};
 if(message.document)return {...message.document,name:message.document.file_name||'Документ',kind:'file'};
 if(message.photo?.length)return {...message.photo.at(-1),name:'Фото.jpg',kind:'image'};
 if(message.sticker&&!message.sticker.is_animated)return {...message.sticker,name:message.sticker.is_video?'Стикер.webm':'Стикер.webp',kind:message.sticker.is_video?'video':'image'};
 return null;
}
export function createSupport({db,current,send,adminId,origin,now=Date.now,pushSend}){
 const admin=String(adminId||''),enabled=!!send&&/^[1-9]\d*$/.test(admin);
 db.exec(`CREATE TABLE IF NOT EXISTS support_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('user','admin')),text TEXT NOT NULL,client_id TEXT,fingerprint TEXT,created_at INTEGER NOT NULL,read_at INTEGER,UNIQUE(user_id,client_id));
 CREATE INDEX IF NOT EXISTS support_messages_user ON support_messages(user_id,id);
 CREATE TABLE IF NOT EXISTS support_files(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,message_id INTEGER REFERENCES support_messages(id) ON DELETE CASCADE,name TEXT NOT NULL,mime TEXT NOT NULL,kind TEXT NOT NULL,size INTEGER NOT NULL,bytes BLOB NOT NULL,created_at INTEGER NOT NULL,client_id TEXT,UNIQUE(user_id,client_id));
 CREATE INDEX IF NOT EXISTS support_files_message ON support_files(message_id);
 CREATE TABLE IF NOT EXISTS support_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT,message_id INTEGER REFERENCES support_messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,kind TEXT NOT NULL,payload TEXT NOT NULL,file_id TEXT REFERENCES support_files(id) ON DELETE CASCADE,telegram_id INTEGER,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,last_error TEXT);
 CREATE INDEX IF NOT EXISTS support_outbox_pending ON support_outbox(next_attempt) WHERE telegram_id IS NULL;
 CREATE TABLE IF NOT EXISTS support_telegram_map(telegram_id INTEGER PRIMARY KEY,message_id INTEGER NOT NULL REFERENCES support_messages(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS support_telegram_groups(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS support_inbox(update_id INTEGER PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,message_id INTEGER REFERENCES support_messages(id),payload TEXT NOT NULL,done INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,last_error TEXT);`);
 const push=createSupportPush({db,origin,now,...(pushSend?{send:pushSend}:{})});
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
 const publicFile=f=>({id:f.id,name:f.name,mime:f.mime,kind:f.kind,size:f.size});
 function capacity(user,size){
  if(db.prepare('SELECT coalesce(sum(size),0) n FROM support_files WHERE user_id=?').get(user).n+size>USER_BYTES)fail(413,'Лимит вложений чата — 200 МБ. Обратитесь в поддержку текстом.');
  if(db.prepare('SELECT coalesce(sum(size),0) n FROM support_files').get().n+size>TOTAL_BYTES)fail(503,'Хранилище вложений заполнено. Пока отправьте сообщение текстом.');
 }
 function storeFile(user,{bytes,name,kind='file',clientId=null}){
  if(!bytes?.length||bytes.length>MAX_SUPPORT_FILE)fail(413,'Файл должен быть непустым и не больше 20 МБ.');
  capacity(user,bytes.length);
  const mime=safeMediaType(bytes);
  const actualKind=kind==='voice'&&/^(audio|video)\//.test(mime)?'voice':mime.startsWith('image/')?'image':mime.startsWith('audio/')?'audio':mime.startsWith('video/')?'video':'file';
  const id=randomUUID();db.prepare('INSERT INTO support_files(id,user_id,name,mime,kind,size,bytes,created_at,client_id) VALUES(?,?,?,?,?,?,?,?,?)').run(id,user,cleanName(name),mime,actualKind,bytes.length,bytes,now(),clientId);
  return publicFile(db.prepare('SELECT * FROM support_files WHERE id=?').get(id));
 }
 function outbox(user,message,kind,payload,file=null){db.prepare('INSERT INTO support_outbox(message_id,user_id,kind,payload,file_id) VALUES(?,?,?,?,?)').run(message,user,kind,JSON.stringify(payload),file);}
 function metadata(user){
  const email=db.prepare('SELECT email FROM accounts WHERE id=?').get(user)?.email||user;
  return `Поддержка «Созвучия»\nАккаунт: ${email}\nОтветьте на это сообщение (текстом, голосовым или файлом).`;
 }
 function serialize(message){
  return {id:message.id,role:message.role,text:message.text,createdAt:message.created_at,readAt:message.read_at,
   delivery:message.role==='admin'?'received':db.prepare('SELECT 1 FROM support_outbox WHERE message_id=? AND telegram_id IS NULL').get(message.id)?'pending':'sent',
   files:db.prepare('SELECT id,name,mime,kind,size FROM support_files WHERE message_id=? AND user_id=? ORDER BY created_at,id').all(message.id,message.user_id).map(publicFile)};
 }
 async function route(req,url,body){
  if(!url.pathname.startsWith('/api/support/'))return null;
  try{
   const user=current(req)?.userId;if(!user)fail(401,'Войдите в аккаунт.');
   const action=url.pathname.slice('/api/support/'.length);
   if(req.method==='GET'&&action==='messages'){
    const before=Number(url.searchParams.get('before'))||Number.MAX_SAFE_INTEGER;
    const rows=db.prepare('SELECT * FROM support_messages WHERE user_id=? AND id<? ORDER BY id DESC LIMIT 61').all(user,before);
    return json({messages:rows.slice(0,60).reverse().map(serialize),hasMore:rows.length>60,enabled,maxFileSize:MAX_SUPPORT_FILE});
   }
   if(req.method==='GET'&&action==='status')return json({enabled,unread:db.prepare("SELECT count(*) n FROM support_messages WHERE user_id=? AND role='admin' AND read_at IS NULL").get(user).n,latest:db.prepare('SELECT max(id) id FROM support_messages WHERE user_id=?').get(user).id||0,publicKey:push.publicKey});
   if(req.method==='GET'&&action.startsWith('files/')){
    if(url.searchParams.get('account')!==user)fail(403,'Файл недоступен этому аккаунту.');
    const file=db.prepare('SELECT * FROM support_files WHERE id=? AND user_id=? AND message_id IS NOT NULL').get(action.slice(6),user);if(!file)fail(404,'Файл не найден.');
    const inline=url.searchParams.get('preview')==='1'&&file.mime!=='application/octet-stream';
    const headers={'Cache-Control':'private, no-store','Content-Type':inline?file.mime:'application/octet-stream','Content-Disposition':`${inline?'inline':'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g,'%27')}`,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Accept-Ranges':'bytes'};
    // Audio/video seeking (including Safari) must not require another authorization mechanism.
    const range=String(req.headers.range||'').match(/^bytes=(\d+)-(\d*)$/);
    if(range){const start=Number(range[1]),end=range[2]?Math.min(Number(range[2]),file.size-1):file.size-1;if(start>end||start>=file.size)return new Response(null,{status:416,headers:{...headers,'Content-Range':`bytes */${file.size}`}});return new Response(Buffer.from(file.bytes).subarray(start,end+1),{status:206,headers:{...headers,'Content-Range':`bytes ${start}-${end}/${file.size}`,'Content-Length':String(end-start+1)}});}
    return new Response(file.bytes,{headers:{...headers,'Content-Length':String(file.size)}});
   }
   if(req.method!=='POST')fail(405,'Метод недоступен.');
   if(action==='uploads'){
    if(!enabled)fail(503,'Поддержка временно недоступна.');
    const clientId=url.searchParams.get('id');if(!/^[\w-]{16,100}$/.test(clientId||''))fail(400,'Не указан идентификатор файла.');
    const existing=db.prepare('SELECT * FROM support_files WHERE user_id=? AND client_id=?').get(user,clientId);if(existing){if(existing.size!==body.length||!Buffer.from(existing.bytes).equals(body))fail(409,'Этот идентификатор уже использован для другого файла.');return json({file:publicFile(existing)});}
    if(db.prepare('SELECT count(*) n FROM support_files WHERE user_id=? AND message_id IS NULL').get(user).n>=20)fail(429,'Отправьте уже прикреплённые файлы или удалите их.');
    return json({file:storeFile(user,{bytes:body,name:url.searchParams.get('name'),kind:url.searchParams.get('kind'),clientId})},201);
   }
   let data;try{data=JSON.parse(body.toString());if(!data||typeof data!=='object'||Array.isArray(data))throw Error();}catch{fail(400,'Неверный формат запроса.');}
   if(action==='uploads/remove'){db.prepare('DELETE FROM support_files WHERE id=? AND user_id=? AND message_id IS NULL').run(String(data.id||''),user);return json({ok:true});}
   if(action==='messages'){
    if(!enabled)fail(503,'Поддержка временно недоступна.');
    const text=String(data.text||'').trim(),files=data.files||[];
    if(!Array.isArray(files)||files.length>5||files.some(x=>typeof x!=='string')||new Set(files).size!==files.length||text.length>12000||(!text&&!files.length))fail(400,'Добавьте текст до 12 000 символов или до 5 файлов.');
    if(!/^[\w-]{16,100}$/.test(data.id||''))fail(400,'Неверный идентификатор сообщения.');
    const hash=fingerprint(text,files),existing=db.prepare('SELECT * FROM support_messages WHERE user_id=? AND client_id=?').get(user,data.id);
    if(existing){if(existing.fingerprint!==hash)fail(409,'Это сообщение уже отправлено с другим содержимым.');return json({message:serialize(existing)});}
    if(db.prepare("SELECT count(*) n FROM support_messages WHERE user_id=? AND role='user' AND created_at>?").get(user,now()-60000).n>=20)fail(429,'Слишком много сообщений. Подождите минуту.');
    const message=transaction(()=>{
     for(const id of files)if(!db.prepare('SELECT 1 FROM support_files WHERE id=? AND user_id=? AND message_id IS NULL').get(id,user))fail(404,'Вложение не найдено. Прикрепите его заново.');
     const id=Number(db.prepare("INSERT INTO support_messages(user_id,role,text,client_id,fingerprint,created_at) VALUES(?,'user',?,?,?,?)").run(user,text,data.id,hash,now()).lastInsertRowid);
     for(const file of files)db.prepare('UPDATE support_files SET message_id=? WHERE id=? AND user_id=?').run(id,file,user);
     const header=`${metadata(user)}\nОбращение №${id}\n\n`;
     const full=header+(text||'Вложения');
     for(let i=0;i<full.length;i+=3500)outbox(user,id,'text',{text:full.slice(i,i+3500)});
     for(const file of files)outbox(user,id,'file',{caption:`Поддержка · обращение №${id}\n${db.prepare('SELECT email FROM accounts WHERE id=?').get(user).email}`},file);
     return db.prepare('SELECT * FROM support_messages WHERE id=?').get(id);
    });
    return json({message:serialize(message)},201);
   }
   if(action==='read'){
    if(!Number.isSafeInteger(data.through)||data.through<0)fail(400,'Неверный номер сообщения.');
    db.prepare("UPDATE support_messages SET read_at=? WHERE user_id=? AND role='admin' AND id<=? AND read_at IS NULL").run(now(),user,data.through);return json({ok:true});
   }
   if(action==='push/subscribe'){push.subscribe(user,req,data);return json({ok:true});}
   if(action==='push/unsubscribe'){db.prepare('DELETE FROM support_subscriptions WHERE endpoint=? AND user_id=?').run(String(data.endpoint||''),user);return json({ok:true});}
   fail(404,'Не найдено.');
  }catch(error){if(error.status)return json({error:error.message},error.status);console.error('Support API failed');return json({error:'Не удалось выполнить запрос поддержки.'},500);}
 }
 // Inbound updates are durably accepted before polling advances its cursor; downloading
 // media is done by a separate queue, so it cannot block login codes or other replies.
 function processUpdate(update){
  const m=update?.message;
  if(!enabled||!m||String(m.chat?.id)!==admin||m.chat?.type!=='private'||String(m.from?.id)!==admin||m.from?.is_bot||!Number.isSafeInteger(update.update_id))return false;
  const reply=m.reply_to_message?.message_id;
  const link=(reply?db.prepare('SELECT * FROM support_telegram_map WHERE telegram_id=?').get(reply):null)||(!reply&&m.media_group_id?db.prepare('SELECT user_id FROM support_telegram_groups WHERE id=? AND created_at>?').get(String(m.media_group_id),now()-3600000):null);
  if(!link)return false;
  transaction(()=>{if(m.media_group_id)db.prepare('INSERT OR IGNORE INTO support_telegram_groups VALUES(?,?,?)').run(String(m.media_group_id),link.user_id,now());db.prepare('INSERT OR IGNORE INTO support_inbox(update_id,user_id,payload) VALUES(?,?,?)').run(update.update_id,link.user_id,JSON.stringify(m));});
  return true;
 }
 const retry=(table,row,error)=>{const delay=Math.max(Math.min(1800000,5000*2**Math.min(row.attempts,9)),(Number(error.retryAfter)||0)*1000);db.prepare(`UPDATE ${table} SET attempts=attempts+1,next_attempt=?,last_error=? WHERE ${table==='support_inbox'?'update_id':'id'}=?`).run(now()+delay,'Delivery unavailable'+(error.apiCode?' ('+Number(error.apiCode)+')':''),table==='support_inbox'?row.update_id:row.id);};
 let busy=false;
 async function flush(){
  if(busy||!enabled)return;busy=true;
  try{
   db.prepare('DELETE FROM support_files WHERE message_id IS NULL AND created_at<?').run(now()-86400000);
   for(const row of db.prepare('SELECT * FROM support_inbox WHERE done=0 AND next_attempt<=? ORDER BY update_id LIMIT 10').all(now())){
    try{
     const message=JSON.parse(row.payload),attachment=telegramFile(message);let bytes=null,error='';
     if(attachment){
      if(attachment.file_size>MAX_SUPPORT_FILE)error='Файл больше 20 МБ. Пришлите меньший файл или ссылку.';
      else try{
       capacity(row.user_id,attachment.file_size||MAX_SUPPORT_FILE);
       const file=await send('getFile',{file_id:attachment.file_id});
       bytes=await send.download(file.file_path,MAX_SUPPORT_FILE);
      }catch(e){if(e.permanent||e.status||e.apiCode===400)error='Не удалось принять вложение. Пришлите файл до 20 МБ или ссылку.';else throw e;}
     }
     let text=String(message.text||message.caption||'');
     if(message.contact)text+=[message.contact.first_name,message.contact.last_name,message.contact.phone_number].filter(Boolean).join(' ');
     if(message.location)text+=`https://maps.google.com/?q=${Number(message.location.latitude)},${Number(message.location.longitude)}`;
     if(!text&&!attachment)error='Такой тип сообщения не поддерживается. Ответьте текстом, фото, голосовым, видео или файлом.';
     transaction(()=>{
      if(error){outbox(row.user_id,null,'ack',{text:error,reply_parameters:{message_id:message.message_id}});db.prepare('UPDATE support_inbox SET done=1,last_error=? WHERE update_id=?').run(error,row.update_id);return;}
      const id=Number(db.prepare("INSERT INTO support_messages(user_id,role,text,created_at) VALUES(?,'admin',?,?)").run(row.user_id,text,now()).lastInsertRowid);
      if(bytes){const f=storeFile(row.user_id,{bytes,name:attachment.name,kind:attachment.kind});db.prepare('UPDATE support_files SET message_id=? WHERE id=?').run(id,f.id);}
      db.prepare('INSERT OR IGNORE INTO support_telegram_map VALUES(?,?,?)').run(message.message_id,id,row.user_id);
      db.prepare('UPDATE support_inbox SET done=1,message_id=?,last_error=NULL WHERE update_id=?').run(id,row.update_id);
      outbox(row.user_id,id,'ack',{text:'Ответ доставлен в чат «Созвучия».',reply_parameters:{message_id:message.message_id}});
      push.enqueue(row.user_id,id);
     });
    }catch(error){retry('support_inbox',row,error);}
   }
   for(const row of db.prepare(`SELECT o.* FROM support_outbox o WHERE o.telegram_id IS NULL AND o.next_attempt<=? AND NOT EXISTS (SELECT 1 FROM support_outbox p WHERE p.message_id=o.message_id AND p.id<o.id AND p.telegram_id IS NULL) ORDER BY o.id LIMIT 10`).all(now())){
    try{
     const payload={chat_id:admin,...JSON.parse(row.payload)};let result;
     if(row.kind==='file'){
      const f=db.prepare('SELECT * FROM support_files WHERE id=?').get(row.file_id);
      let bytes=f.bytes,name=f.name;const voice=f.kind==='voice';
      if(voice&&!['audio/ogg','audio/mpeg','audio/mp4','video/mp4'].includes(f.mime)){bytes=await voiceToOgg(bytes);name='Голосовое сообщение.ogg';}
      result=await send(voice?'sendVoice':'sendDocument',payload,{field:voice?'voice':'document',name,bytes});
     }else result=await send('sendMessage',{...payload,link_preview_options:{is_disabled:true}});
     if(!Number.isSafeInteger(result?.message_id))throw Error('No Telegram message ID');
     transaction(()=>{db.prepare('UPDATE support_outbox SET telegram_id=?,last_error=NULL WHERE id=?').run(result.message_id,row.id);if(row.message_id)db.prepare('INSERT OR IGNORE INTO support_telegram_map VALUES(?,?,?)').run(result.message_id,row.message_id,row.user_id);});
    }catch(error){retry('support_outbox',row,error);if(error.apiCode===429){db.prepare('UPDATE support_outbox SET next_attempt=max(next_attempt,?) WHERE telegram_id IS NULL').run(now()+Math.max(30000,(Number(error.retryAfter)||30)*1000));break;}}
   }
  }finally{busy=false;}
 }
 function start(){const kick=()=>{void flush().catch(()=>console.error('Support delivery failed'));void push.flush().catch(()=>console.error('Support push failed'));};kick();const timer=setInterval(kick,2000);timer.unref();return()=>clearInterval(timer);}
 return {route,processUpdate,flush,start,logout:push.logout,push};
}
