import {collectiveType} from '../lib/collective-type.mjs';
import {tr,getLanguage,validLanguage} from '../lib/i18n.mjs';
import {initializeLanguages,requestLanguage,accountLanguage,saveLanguage,inLanguage,localizeResponse} from './languages.mjs';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync,existsSync,mkdirSync,chmodSync} from 'node:fs';
import path from 'node:path';
import {handleApi} from '../dist-local/api.mjs';
import {sqliteAdapter} from './sqlite-adapter.mjs';
import {telegramApi} from './telegram-api.mjs';
import {pollTelegram} from './telegram-polling.mjs';
import {handleMonitorUpdate} from './telegram-monitor.mjs';
import {createTelegramAuth} from './telegram-auth.mjs';
import {telegramRoutes} from './telegram-pages.mjs';
import {createRegistrationNotifications} from './registration-notifications.mjs';
import {createProgress,createHealth} from './health.mjs';
import {startBackups} from './backups.mjs';
import {createTableImports} from './table-import-service.mjs';
import {createSupport,MAX_SUPPORT_FILE} from './support-service.mjs';
process.umask(0o077);
const derive=promisify(scrypt),ROOT=path.resolve('dist-local/client'),DATA=process.env.DATA_DIR||'./data';mkdirSync(DATA,{recursive:true,mode:0o700});chmodSync(DATA,0o700);
const db=new DatabaseSync(path.join(DATA,'choir.sqlite'));chmodSync(path.join(DATA,'choir.sqlite'),0o600);db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
db.exec(`CREATE TABLE IF NOT EXISTS choirs(id TEXT PRIMARY KEY,owner TEXT NOT NULL,state TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,password TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS song_dictionaries(user_id TEXT PRIMARY KEY NOT NULL,titles TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS singing_dictionaries(user_id TEXT PRIMARY KEY NOT NULL,titles TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS choirs_owner ON choirs(owner);
CREATE INDEX IF NOT EXISTS choirs_share_token ON choirs(json_extract(state,'$.share.token'));
CREATE INDEX IF NOT EXISTS choirs_invite ON choirs(json_extract(state,'$.invite'));`);
initializeLanguages(db);
const adapter=sqliteAdapter(db);
const SECURE=process.env.COOKIE_SECURE!=='false',ORIGIN=process.env.APP_ORIGIN||'http://localhost:18610',rates=new Map();
const hash=t=>createHash('sha256').update(t).digest('hex');
const cookie=(token,age=2592000)=>`choir_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${SECURE?'; Secure':''}`;
function current(req){
 const cookies=(req.headers.cookie||'').split(';').map(value=>value.trim());
 const token=cookies.find(value=>value.startsWith('choir_session='))?.slice(14);
 if(!token)return null;
 const digest=hash(token);
 const session=db.prepare('SELECT user_id AS userId FROM sessions WHERE token=? AND expires>?').get(digest,Date.now());
 if(!session)return null;
 if(cookies.includes('choir_offline_account=local-signout.'+encodeURIComponent(session.userId))){
  // Expire only the session that was explicitly closed on this device.
  support.logout(req);
  db.prepare('DELETE FROM sessions WHERE token=? AND user_id=?').run(digest,session.userId);
  return null;
 }
 return session;
}
// The readable marker can veto an offline fallback after a login switch. Only
// the HttpOnly session token is used to authenticate API requests.
function sessionResponse(userId,token,back){
 const headers=new Headers({'Cache-Control':'no-store'});
 if(back)headers.set('Location',back);
 headers.append('Set-Cookie',cookie(token,token?2592000:0));
 headers.append('Set-Cookie',`choir_offline_account=${encodeURIComponent(userId)}; SameSite=Lax; Path=/; Max-Age=34560000${SECURE?'; Secure':''}`);
 return new Response(null,{status:back?303:204,headers});
}
function createSession(userId, back='/') {const token=randomBytes(32).toString('hex');db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(token),userId,Date.now()+2592000000);return sessionResponse(userId,token,back);}
const telegramEnabled=!!(process.env.TELEGRAM_BOT_TOKEN&&process.env.TELEGRAM_BOT_USERNAME&&process.env.TELEGRAM_WEBHOOK_SECRET&&process.env.AUTH_CODE_SECRET);
const pollingEnabled=telegramEnabled&&process.env.TELEGRAM_DELIVERY==='polling';
const pollingProgress=createProgress({enabled:pollingEnabled});
const notificationProgress=createProgress({enabled:!!(process.env.TELEGRAM_REGISTRATION_ADMIN_ID&&process.env.TELEGRAM_BOT_TOKEN)});
const telegram=telegramEnabled?createTelegramAuth({db,origin:ORIGIN,secret:process.env.AUTH_CODE_SECRET,send:telegramApi(process.env.TELEGRAM_BOT_TOKEN,process.env.TELEGRAM_PROXY)}):null;
const telegramRoute=telegramRoutes({db,auth:telegram,enabled:telegramEnabled,username:process.env.TELEGRAM_BOT_USERNAME,current,createSession,secure:SECURE,origin:ORIGIN});
const registrationNotifications=process.env.TELEGRAM_REGISTRATION_ADMIN_ID?createRegistrationNotifications({db,
 chatId:process.env.TELEGRAM_REGISTRATION_ADMIN_ID,origin:ORIGIN,
 progress:notificationProgress.mark,
 send:process.env.TELEGRAM_BOT_TOKEN?telegramApi(process.env.TELEGRAM_BOT_TOKEN,process.env.TELEGRAM_PROXY):null}):null;
const tableImports=createTableImports({db,current,workerToken:process.env.IMPORT_WORKER_TOKEN,origin:ORIGIN,send:process.env.TELEGRAM_BOT_TOKEN?telegramApi(process.env.TELEGRAM_BOT_TOKEN,process.env.TELEGRAM_PROXY):null});
const stopTableImports=tableImports.start();
const support=createSupport({db,current,origin:ORIGIN,adminId:process.env.TELEGRAM_SUPPORT_ADMIN_ID||process.env.TELEGRAM_REGISTRATION_ADMIN_ID,send:process.env.TELEGRAM_BOT_TOKEN?telegramApi(process.env.TELEGRAM_BOT_TOKEN,process.env.TELEGRAM_PROXY):null});
const monitorSend=telegramEnabled?telegramApi(process.env.TELEGRAM_BOT_TOKEN,process.env.TELEGRAM_PROXY):null;
const processTelegramUpdate = async update => {
  if (await handleMonitorUpdate(update, health, monitorSend)) return;
  if (!support.processUpdate(update)) {
    await telegram.processUpdate(update);
  }
};
support.start();
const backups=startBackups({db,directory:process.env.BACKUP_DIR});
const health=createHealth({db,root:ROOT,polling:pollingProgress,notifications:notificationProgress,
 telegramConfigured:process.env.TELEGRAM_REQUIRED!=='true'||pollingEnabled,backupStatus:backups.healthy});
const htmlEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function authPage(returnTo,error='',status=200){return new Response(`<!doctype html><html lang="${getLanguage()}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${tr('Вход — Созвучие')}</title><link rel="stylesheet" href="/auth-motion.css"><style>body{font:16px system-ui;background:#f5f7f6;color:#18332f;margin:0}main{max-width:370px;margin:8vh auto;padding:30px}h1{font:40px Georgia}p{color:#657873;line-height:1.6}label{display:block;margin:20px 0}input,button,select{box-sizing:border-box;width:100%;padding:14px;font:inherit;border:1px solid #cbd8d1;border-radius:10px;margin-top:8px}button{background:#174d46;color:white;cursor:pointer}.secondary{background:white;color:#174d46}small{display:block;color:#657873;margin:18px 0;line-height:1.6}.error{color:#a33}a{color:#174d46}</style><main><form method="get" action="/auth/login"><input type="hidden" name="return_to" value="${htmlEscape(returnTo)}"><label>${tr("Язык приложения")}<select name="lang" onchange="this.form.submit()" aria-label="${tr("Язык приложения")}">${[["ru","Русский"],["en","English"],["de","Deutsch"]].map(([value,label])=>`<option value="${value}"${value===getLanguage()?" selected":""}>${label}</option>`).join("")}</select></label><noscript><button>OK</button></noscript></form><h1>${tr('Созвучие')}</h1><p>${tr('Кабинет дирижёра')}</p>${error?`<p class="error" role="alert">${htmlEscape(tr(error))}</p>`:''}<form method="post" action="/auth/login"><input type="hidden" name="return_to" value="${htmlEscape(returnTo)}"><input type="hidden" name="language" value="${getLanguage()}"><label>${tr('Электронная почта')}<input type="email" name="email" autocomplete="username" required maxlength="200"></label><label>${tr('Пароль')}<input type="password" name="password" autocomplete="current-password" required minlength="10" maxlength="200"></label><button name="action" value="login">${tr('Войти')}</button><button class="secondary" name="action" value="register">${tr('Создать аккаунт')}</button><small>${tr('Для нового аккаунта придумайте пароль от 10 символов. Каждый дирижёр видит только свои коллективы. Восстановление доступа — через заранее привязанный Telegram или администратора.')}</small></form>${telegramEnabled?`<p><a href="/auth/telegram/code?purpose=login&amp;return_to=${encodeURIComponent(returnTo)}">${tr('Войти по коду из Telegram')}</a></p><p><a href="/auth/telegram/code?purpose=reset&amp;return_to=${encodeURIComponent(returnTo)}">${tr('Забыли пароль?')}</a></p>`:''}<a href="/">${tr('На главную')}</a></main></html>`,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
async function dispatch(req,body){const url=new URL(req.url,ORIGIN);const origin=req.headers.origin;
 if(process.env.TRUST_PROXY==='true'&&req.headers['x-forwarded-proto']==='http'&&new URL(ORIGIN).protocol==='https:')return new Response(null,{status:308,headers:{Location:new URL(ORIGIN).origin+url.pathname+url.search}});
 if(url.pathname==='/telegram/webhook'){
  if(req.method!=='POST'||!telegramEnabled)return new Response(null,{status:404});
  const supplied=String(req.headers['x-telegram-bot-api-secret-token']||''),expected=process.env.TELEGRAM_WEBHOOK_SECRET;
  if(!timingSafeEqual(Buffer.from(hash(supplied)),Buffer.from(hash(expected))))return new Response(null,{status:403});
  let update;try{update=JSON.parse(body.toString())}catch{return new Response(null,{status:400})}
  try{await processTelegramUpdate(update);return Response.json({ok:true})}catch{console.error('Telegram webhook processing failed');return new Response(null,{status:503})}
 }
 const internalImport=await tableImports.internal(req,url,body);if(internalImport)return internalImport;
 if(req.method!=='GET'&&origin!==new URL(ORIGIN).origin)return new Response('Недопустимый источник',{status:403});
 if((url.pathname.startsWith('/api/')||url.pathname==='/auth/logout')&&req.headers['x-choir-account']&&req.headers['x-choir-account']!==current(req)?.userId)return Response.json({error:'Аккаунт изменился. Обновите страницу.'},{status:401,headers:{'Cache-Control':'no-store'}});
 const telegramResponse=await telegramRoute(req,url,body);if(telegramResponse)return telegramResponse;
 if(url.pathname==='/healthz'||url.pathname==='/readyz'){
  const status=health(),ok=url.pathname==='/healthz'?status.live:status.ok;
  return Response.json({...status,ok},{status:ok?200:503,headers:{'Cache-Control':'no-store'}});
 }
 if(url.pathname==='/auth/logout'&&req.method==='POST'){support.logout(req);const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('choir_session='))?.slice(14);if(token)db.prepare('DELETE FROM sessions WHERE token=?').run(hash(token));return sessionResponse('signed-out','',null);}
 if(url.pathname==='/auth/login'){
  const form=new URLSearchParams(body.toString()),rawReturn=req.method==='POST'?form.get('return_to'):url.searchParams.get('return_to');const back=rawReturn&&rawReturn.startsWith('/')&&!rawReturn.startsWith('//')&&!/[\\\r\n]/.test(rawReturn)?rawReturn:'/';
  if(req.method==='GET'){const lang=url.searchParams.get('lang');if(validLanguage(lang))return inLanguage(lang,()=>{const response=authPage(back);response.headers.set('Set-Cookie',`choir_language=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${SECURE?'; Secure':''}`);return response;});return authPage(back);}
  if(req.method!=='POST')return new Response(null,{status:405});
  const email=(form.get('email')||'').trim().toLowerCase(),password=form.get('password')||'',ip=process.env.TRUST_PROXY==='true'?String(req.headers['x-real-ip']||req.socket.remoteAddress):req.socket.remoteAddress;
  const ipKey=hash('ip|'+ip),ipBucket=rates.get(ipKey)||{count:0,until:Date.now()+600000};if(ipBucket.until<Date.now()){ipBucket.count=0;ipBucket.until=Date.now()+600000;}ipBucket.count++;rates.set(ipKey,ipBucket);if(ipBucket.count>80)return authPage(back,'Слишком много запросов. Подождите 10 минут.',429);
  const key=hash(ip+'|'+email),bucket=rates.get(key)||{count:0,until:Date.now()+600000};if(bucket.until<Date.now()){bucket.count=0;bucket.until=Date.now()+600000;}bucket.count++;rates.set(key,bucket);if(rates.size>10000)for(const [k,v]of rates)if(v.until<Date.now())rates.delete(k);
  if(bucket.count>15)return authPage(back,'Слишком много попыток. Подождите 10 минут.',429);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>200||password.length<10||password.length>200)return authPage(back,'Укажите почту и пароль от 10 до 200 символов.',400);
  let account=db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
  if(form.get('action')==='register'){
   if(account)return authPage(back,'Этот адрес уже зарегистрирован. Используйте вход.',409);
   const salt=randomBytes(16).toString('hex'),key=await derive(password,salt,64);const id=crypto.randomUUID();
   const createdAt=new Date().toISOString();
   db.exec('BEGIN IMMEDIATE');
   try{
    db.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run(id,email,salt+':'+key.toString('hex'),createdAt);
    saveLanguage(db,id,validLanguage(form.get('language'))?form.get('language'):getLanguage());
    registrationNotifications?.enqueue({id,email,createdAt});
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');if(db.prepare('SELECT 1 FROM accounts WHERE email=?').get(email))return authPage(back,'Этот адрес уже зарегистрирован.',409);throw error;}
   account={id};registrationNotifications?.kick();
  }else{
   const [salt,want]=(account?.password||'00000000000000000000000000000000:'+Buffer.alloc(64).toString('hex')).split(':');const got=await derive(password,salt,64);if(!account||!timingSafeEqual(got,Buffer.from(want,'hex'))||db.prepare('SELECT password FROM accounts WHERE id=?').get(account.id)?.password!==account.password)return authPage(back,'Почта или пароль не совпадают.',401);
  }
  return createSession(account.id,back);
 }
 if(url.pathname==='/api/me'||url.pathname==='/api/preferences'){
  const user=current(req);if(!user)return Response.json({error:tr('Войдите в кабинет дирижёра')},{status:401});
  if(url.pathname==='/api/me'&&req.method==='GET')return Response.json({id:user.userId,language:accountLanguage(db,user.userId)},{headers:{'Cache-Control':'no-store'}});
  if(url.pathname==='/api/preferences'&&req.method==='POST'){
   let input;try{input=JSON.parse(body.toString())}catch{return Response.json({error:tr('Некорректный JSON')},{status:400});}
   if(!input||!validLanguage(input.language))return Response.json({error:tr('Недопустимый язык')},{status:400});
   saveLanguage(db,user.userId,input.language);return Response.json({language:input.language},{headers:{'Cache-Control':'no-store'}});
  }
  return new Response(null,{status:405});
 }
 const importResponse=await tableImports.route(req,url,body);if(importResponse)return importResponse;
 const supportResponse=await support.route(req,url,body);if(supportResponse)return supportResponse;
 if(url.pathname.startsWith('/api/')){const headers=new Headers();for(const [k,v]of Object.entries(req.headers))if(v&& !['host','content-length','connection','transfer-encoding'].includes(k))headers.set(k,Array.isArray(v)?v.join(','):v);const request=new Request(url,{method:req.method,headers,...(req.method==='GET'?{}:{body})});return handleApi(request,adapter,async()=>current(req));}
 if(url.pathname==='/manifest.webmanifest'&&req.method==='GET'){const manifest=JSON.parse(readFileSync(path.join(ROOT,'manifest.webmanifest'),'utf8'));return Response.json({...manifest,name:tr('Созвучие — учёт хора',[],getLanguage(),collectiveType(url.searchParams.get('collectiveType'))),short_name:tr('Созвучие'),lang:getLanguage()},{headers:{'Content-Type':'application/manifest+json','Cache-Control':'no-store','Vary':'Cookie, Accept-Language'}});}
 if(req.method!=='GET'&&req.method!=='HEAD')return new Response(null,{status:405});
 const decoded=decodeURIComponent(url.pathname),file=path.resolve(ROOT,'.'+decoded);if(!file.startsWith(ROOT+path.sep)&&file!==ROOT)return new Response(null,{status:403});const target=existsSync(file)&&path.extname(file)?file:path.join(ROOT,'index.html');if(!existsSync(target))return new Response('Сборка отсутствует',{status:503});
 let content=readFileSync(target);if(target.endsWith('index.html')){const lang=requestLanguage(req,db,current);content=Buffer.from(content.toString().replace('<html lang="ru">',`<html lang="${lang}">`).replace('window.CHOIR_LOCAL=true',`window.CHOIR_LOCAL=true;window.CHOIR_LANGUAGE=${JSON.stringify(lang)}`).replace('Созвучие — учёт хора',tr('Созвучие — учёт хора',[],lang)).replace('content="Созвучие"',`content="${tr('Созвучие',[],lang)}"`));}
 return new Response(content,{headers:{'Content-Type':mime[path.extname(target)]||'application/octet-stream','Cache-Control':target.endsWith('index.html')||target.endsWith('sw.js')?'no-cache':target.includes('/assets/')?'public, max-age=31536000, immutable':'public, max-age=3600'}});
}
const server=http.createServer(async(req,res)=>{try{const supportUpload=req.method==='POST'&&req.url.startsWith('/api/support/uploads?');if(supportUpload&&(req.headers.origin!==new URL(ORIGIN).origin||!current(req)||req.headers['x-choir-account']&&req.headers['x-choir-account']!==current(req)?.userId)){res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Войдите в аккаунт и обновите страницу.'}));return;}if(req.method==='POST'&&req.url.startsWith('/api/table-import/uploads?')&&!current(req)){res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'Войдите в аккаунт.'}));return;}const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>(supportUpload?MAX_SUPPORT_FILE:req.method==='POST'&&req.url.startsWith('/api/table-import/uploads?')?10*1024*1024:2000000)){res.writeHead(413);res.end('Слишком большой запрос');return;}chunks.push(chunk);}const lang=requestLanguage(req,db,current);const response=await inLanguage(lang,async()=>localizeResponse(await dispatch(req,Buffer.concat(chunks)),lang));const outgoing=Object.fromEntries(response.headers);const cookies=response.headers.getSetCookie();if(cookies.length)outgoing['set-cookie']=cookies;res.writeHead(response.status,{'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin',...outgoing});res.end(Buffer.from(await response.arrayBuffer()));}catch(e){console.error(e.message);res.writeHead(500);res.end('Не удалось выполнить запрос');}});
server.requestTimeout=120000;server.headersTimeout=10000;server.listen(Number(process.env.PORT||18610),'0.0.0.0',()=>console.log('Созвучие: порт '+(process.env.PORT||18610)));

if(pollingEnabled)pollTelegram({db,call:telegramApi(process.env.TELEGRAM_BOT_TOKEN,process.env.TELEGRAM_PROXY),processUpdate:processTelegramUpdate,progress:pollingProgress.mark}).then(()=>{pollingProgress.stop();console.error('Telegram polling stopped');process.exit(1)},()=>{pollingProgress.stop();console.error('Telegram polling failed');process.exit(1)});
registrationNotifications?.start();
