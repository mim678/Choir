import {tr} from './i18n.mjs';
import webpush from 'web-push';
import {createHash} from 'node:crypto';
export const sessionToken = req => {
 const token=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('choir_session='))?.slice(14);
 return token?createHash('sha256').update(token).digest('hex'):'';
};
export function validPushSubscription(value){
 try {
  const url=new URL(value.endpoint);
  const host=url.hostname;
  if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||value.endpoint.length>2048)return false;
  if(!(host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.push.services.mozilla.com')||host==='web.push.apple.com'||host.endsWith('.notify.windows.com')))return false;
  const {p256dh,auth}=value.keys||{};
  return typeof p256dh==='string'&&typeof auth==='string'&&/^[\w-]+$/.test(p256dh)&&/^[\w-]+$/.test(auth)&&Buffer.from(p256dh,'base64url').length===65&&Buffer.from(auth,'base64url').length===16;
 }catch{return false}
}
export function createSupportPush({db,origin,now=Date.now,send=webpush.sendNotification}){
 db.exec(`CREATE TABLE IF NOT EXISTS support_push_keys(id INTEGER PRIMARY KEY CHECK(id=1),public_key TEXT NOT NULL,private_key TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS support_subscriptions(endpoint TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,subscription TEXT NOT NULL,session_token TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS support_push_queue(id INTEGER PRIMARY KEY AUTOINCREMENT,message_id INTEGER NOT NULL,endpoint TEXT NOT NULL REFERENCES support_subscriptions(endpoint) ON DELETE CASCADE,user_id TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,UNIQUE(message_id,endpoint));`);
 let keys=db.prepare('SELECT * FROM support_push_keys WHERE id=1').get();
 if(!keys){const k=webpush.generateVAPIDKeys();db.prepare('INSERT INTO support_push_keys VALUES(1,?,?)').run(k.publicKey,k.privateKey);keys={public_key:k.publicKey,private_key:k.privateKey};}
 const publicKey=keys.public_key;
 function subscribe(user,req,value){
  if(!validPushSubscription(value))throw Object.assign(new Error('Не удалось проверить подписку уведомлений.'),{status:400});
  const token=sessionToken(req);if(!token)throw Object.assign(new Error('Войдите в аккаунт.'),{status:401});
  if(db.prepare('SELECT count(*) n FROM support_subscriptions WHERE user_id=? AND endpoint<>?').get(user,value.endpoint).n>=10)throw Object.assign(new Error('Уже подключено 10 устройств.'),{status:429});
  // Rebinding a browser to a new login drops notifications queued for its old account.
  db.prepare('DELETE FROM support_push_queue WHERE endpoint=? AND user_id<>?').run(value.endpoint,user);
  const clean={endpoint:value.endpoint,keys:{p256dh:value.keys.p256dh,auth:value.keys.auth}};
  db.prepare(`INSERT INTO support_subscriptions VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,subscription=excluded.subscription,session_token=excluded.session_token,created_at=excluded.created_at`).run(value.endpoint,user,JSON.stringify(clean),token,now());
 }
 function enqueue(user,message){db.prepare(`INSERT OR IGNORE INTO support_push_queue(message_id,endpoint,user_id) SELECT ?,endpoint,user_id FROM support_subscriptions WHERE user_id=?`).run(message,user);}
 function logout(req){db.prepare('DELETE FROM support_subscriptions WHERE session_token=?').run(sessionToken(req));}
 let busy=false;
 async function flush(){
  if(busy)return;busy=true;
  try{
   db.prepare('DELETE FROM support_subscriptions WHERE session_token NOT IN (SELECT token FROM sessions WHERE expires>?)').run(now());
   const rows=db.prepare(`SELECT q.*,s.subscription FROM support_push_queue q JOIN support_subscriptions s ON s.endpoint=q.endpoint AND s.user_id=q.user_id WHERE q.next_attempt<=? ORDER BY q.id LIMIT 12`).all(now());
   for(const row of rows){
    try{
     const language=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_preferences'").get()?db.prepare('SELECT language FROM account_preferences WHERE account_id=?').get(row.user_id)?.language||'ru':'ru';
     await send(JSON.parse(row.subscription),JSON.stringify({language,title:tr('Поддержка «Созвучия»',[],language),body:tr('Вам ответили. Откройте чат поддержки.',[],language),url:'/?support=1',tag:'choir-support'}),{TTL:86400,urgency:'normal',timeout:10000,...(process.env.WEB_PUSH_PROXY||process.env.TELEGRAM_PROXY?{proxy:process.env.WEB_PUSH_PROXY||process.env.TELEGRAM_PROXY}:{}),vapidDetails:{subject:origin,publicKey,privateKey:keys.private_key}});
     db.prepare('DELETE FROM support_push_queue WHERE id=?').run(row.id);
    }catch(e){
     if([404,410].includes(e.statusCode))db.prepare('DELETE FROM support_subscriptions WHERE endpoint=?').run(row.endpoint);
     else if(row.attempts>=11)db.prepare('DELETE FROM support_push_queue WHERE id=?').run(row.id);
     else db.prepare('UPDATE support_push_queue SET attempts=attempts+1,next_attempt=? WHERE id=?').run(now()+Math.min(3600000,30000*2**row.attempts),row.id);
    }
   }
  }finally{busy=false;}
 }
 return {publicKey,subscribe,enqueue,logout,flush};
}
