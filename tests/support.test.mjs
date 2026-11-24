import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createECDH,randomBytes,createHash} from 'node:crypto';
import webpush from 'web-push';
import {createSupport,MAX_SUPPORT_FILE,safeMediaType} from '../standalone/support-service.mjs';
import {validPushSubscription,createSupportPush} from '../lib/support-push.mjs';
function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`PRAGMA foreign_keys=ON;CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT);CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT,expires INTEGER);INSERT INTO accounts VALUES('a','a@example.test'),('b','b@example.test');`);
 let clock=Date.now();const calls=[];let fail=false,next=100;
 const send=async(method,data,file)=>{calls.push({method,data,file});if(fail)throw Object.assign(Error('not logged'),{apiCode:429,retryAfter:30});if(method==='getFile')return {file_path:'voice/hello.oga'};return {message_id:++next};};
 send.download=async()=>Buffer.from('OggS-test-voice');
 const options={db,current:req=>req.headers.user?{userId:req.headers.user}:null,send,adminId:'555',origin:'https://choir.test',now:()=>clock};
 let service=createSupport(options);
 const request=(user,method,path,body,headers={})=>service.route({method,headers:{user,...headers}},new URL('https://choir.test/api/support/'+path),Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body||{})));
 const api=async(user,method,path,body,headers)=>{const response=await request(user,method,path,body,headers);let result;try{result=await response.json()}catch{}return {status:response.status,...result}};
 const upload=async(user='a',bytes=Buffer.from('random-format'),name='file.unknown',kind='file')=>{const result=await api(user,'POST','uploads?'+new URLSearchParams({name,kind,id:crypto.randomUUID()}),bytes);assert.equal(result.status,201);return result.file};
 const message=async(user='a',text='Вопрос',files=[])=>{const id=crypto.randomUUID();const result=await api(user,'POST','messages',{id,text,files});assert.equal(result.status,201);return {...result.message,clientId:id};};
 const admin=(id,reply,fields={},from=555)=>({update_id:id,message:{message_id:id+1000,chat:{id:555,type:'private'},from:{id:from},reply_to_message:{message_id:reply},...fields}});
 return {db,calls,send,api,request,upload,message,admin,get service(){return service},restart(){service=createSupport(options)},advance(ms){clock+=ms},setFail(value){fail=value}};
}
test('Support: isolated messages/files, arbitrary extension, safe content, range requests, retries idempotent',async t=>{
 const f=setup(t);assert.equal((await f.api(null,'GET','messages')).status,401);
 const file=await f.upload('a',Buffer.from('<svg onload="bad()"/>'),'unsafe.svg');assert.equal(file.mime,'application/octet-stream');
 const m=await f.message('a','Вопрос',[file.id]);
 assert.equal((await f.api('b','GET','messages')).messages.length,0);
 assert.equal((await f.api('b','GET',`files/${file.id}?account=b`)).status,404);
 assert.equal((await f.api('a','GET',`files/${file.id}?account=b`)).status,403);
 assert.equal((await f.api('b','POST','messages',{id:crypto.randomUUID(),text:'steal',files:[file.id]})).status,404);
 const response=await f.request('a','GET',`files/${file.id}?account=a&preview=1`);assert.equal(response.headers.get('Content-Type'),'application/octet-stream');assert.match(response.headers.get('Content-Disposition'),/^attachment/);assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 const range=await f.request('a','GET',`files/${file.id}?account=a`,undefined,{range:'bytes=0-3'});assert.equal(range.status,206);assert.equal(await range.text(),'<svg');
 const again=await f.api('a','POST','messages',{id:m.clientId,text:'Вопрос',files:[file.id]});assert.equal(again.message.id,m.id);
 assert.equal((await f.api('a','POST','messages',{id:m.clientId,text:'changed',files:[file.id]})).status,409);
 assert.equal((await f.api('a','GET','messages')).messages.length,1);
 assert.equal((await f.api('a','POST','messages',{id:crypto.randomUUID(),text:'',files:[]})).status,400);
});
test('Support outbox survives restart, retries independently; admin Reply, media and update deduplication',async t=>{
 const f=setup(t);const file=await f.upload();const m=await f.message('a','Очень нужен ответ',[file.id]);
 f.setFail(true);await f.service.flush();assert.equal((await f.api('a','GET','messages')).messages[0].delivery,'pending');
 f.restart();f.setFail(false);f.advance(31000);await f.service.flush();await f.service.flush();
 assert.equal((await f.api('a','GET','messages')).messages[0].delivery,'sent');assert.equal(f.calls.filter(x=>x.method==='sendDocument').length,1);
 const mapping=f.db.prepare('SELECT * FROM support_telegram_map WHERE message_id=? ORDER BY telegram_id').all(m.id);assert.equal(mapping.length,2);
 assert.equal(f.service.processUpdate(f.admin(1,mapping[0].telegram_id,{text:'Поддельный ответ'},666)),false);
 assert.equal(f.service.processUpdate(f.admin(2,987654,{text:'Нет связи'})),false);
 const reply=f.admin(3,mapping[1].telegram_id,{caption:'Объяснение',voice:{file_id:'voice',file_size:15}});
 assert.equal(f.service.processUpdate(reply),true);assert.equal(f.service.processUpdate(reply),true);await f.service.flush();
 const messages=(await f.api('a','GET','messages')).messages;assert.equal(messages.length,2);assert.equal(messages[1].text,'Объяснение');assert.equal(messages[1].files[0].kind,'voice');
 assert.equal((await f.api('a','GET','status')).unread,1);assert.equal((await f.api('b','GET','status')).unread,0);
 await f.api('b','POST','read',{through:messages[1].id});assert.equal((await f.api('a','GET','status')).unread,1);
 await f.api('a','POST','read',{through:messages[1].id});assert.equal((await f.api('a','GET','status')).unread,0);
 f.restart();f.service.processUpdate(reply);await f.service.flush();assert.equal((await f.api('a','GET','messages')).messages.length,2);
 const ownReply=f.admin(4,reply.message.message_id,{text:'Дополнение'});assert.equal(f.service.processUpdate(ownReply),true);await f.service.flush();assert.equal((await f.api('a','GET','messages')).messages.length,3);
});
test('Support rejects oversize, foreign uploads; voice/photos/video/documents from Telegram',async t=>{
 const f=setup(t);const tooBig=await f.api('a','POST','uploads?name=large&id=abcdefghijklmnop',Buffer.alloc(MAX_SUPPORT_FILE+1));assert.equal(tooBig.status,413);
 const file=await f.upload('b');assert.equal((await f.api('a','POST','messages',{id:crypto.randomUUID(),files:[file.id]})).status,404);
 const m=await f.message();await f.service.flush();const root=f.db.prepare('SELECT telegram_id FROM support_telegram_map WHERE message_id=?').get(m.id).telegram_id;
 for(const [i,type]of ['photo','audio','video','video_note','document','animation','sticker'].entries()){
  const fields=type==='photo'?{photo:[{file_id:'p1',file_size:5},{file_id:'p2',file_size:10}]}:{[type]:{file_id:type,file_size:10,file_name:'arbitrary.name'}};
  f.service.processUpdate(f.admin(i+10,root,fields));await f.service.flush();
 }
 assert.equal((await f.api('a','GET','messages')).messages.length,8);
 f.service.processUpdate(f.admin(30,root,{document:{file_id:'large',file_size:MAX_SUPPORT_FILE+1}}));await f.service.flush();
 assert.equal((await f.api('a','GET','messages')).messages.length,8);assert.ok(f.calls.some(x=>/больше 20/.test(x.data.text||'')));
 f.service.processUpdate(f.admin(31,root,{poll:{}}));await f.service.flush();assert.ok(f.calls.some(x=>/тип сообщения/.test(x.data.text||'')));
});
test('Support: pagination, read watermark, MIME sniff, stale upload cleanup, rate limit',async t=>{
 const f=setup(t);await f.upload();f.advance(86400001);await f.service.flush();assert.equal(f.db.prepare('SELECT count(*) n FROM support_files').get().n,0);
 for(let i=0;i<65;i++){await f.message();f.advance(61000)}
 const page=await f.api('a','GET','messages');assert.equal(page.messages.length,60);assert.equal(page.hasMore,true);
 const older=await f.api('a','GET','messages?before='+page.messages[0].id);assert.equal(older.messages.length,5);assert.equal(older.hasMore,false);
 assert.equal(safeMediaType(Buffer.from('OggS')),'audio/ogg');assert.equal(safeMediaType(Buffer.from('<html>')),'application/octet-stream');
 for(let i=0;i<20;i++)await f.message('b');assert.equal((await f.api('b','POST','messages',{id:crypto.randomUUID(),text:'flood'})).status,429);
});
test('Telegram albums keep the explicitly addressed conversation',async t=>{
 const f=setup(t);const m=await f.message();await f.service.flush();const root=f.db.prepare('SELECT telegram_id FROM support_telegram_map WHERE message_id=?').get(m.id).telegram_id;
 const first=f.admin(91,root,{media_group_id:'album-1',document:{file_id:'one',file_size:10}});
 const second=f.admin(92,root,{media_group_id:'album-1',document:{file_id:'two',file_size:10}});delete second.message.reply_to_message;
 assert.equal(f.service.processUpdate(first),true);assert.equal(f.service.processUpdate(second),true);await f.service.flush();assert.equal((await f.api('a','GET','messages')).messages.length,3);assert.equal((await f.api('b','GET','messages')).messages.length,0);
});
function subscription(){const key=createECDH('prime256v1');key.generateKeys();return {endpoint:'https://fcm.googleapis.com/fcm/send/test-device',keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};}
test('Web Push: valid encrypted payload, durable keys, account rebind, expired endpoints, logout',async t=>{
 const f=setup(t),sub=subscription(),sent=[];
 for(const u of ['a','b'])f.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(createHash('sha256').update('token-'+u).digest('hex'),u,Date.now()+1000000);
 assert.equal(validPushSubscription(sub),true);
 for(const endpoint of ['https://127.0.0.1/private','http://fcm.googleapis.com/x','https://fcm.googleapis.com.evil.test/x','https://web.push.apple.com:8443/x'])assert.equal(validPushSubscription({...sub,endpoint}),false);
 const push=createSupportPush({db:f.db,origin:'https://choir.test',send:async(s,p,options)=>{const req=webpush.generateRequestDetails(s,p,options);assert.equal(req.headers['Content-Encoding'],'aes128gcm');assert.ok(req.body.length>p.length);assert.match(req.headers.Authorization,/^vapid /);sent.push(JSON.parse(p));}});
 const req=u=>({headers:{cookie:'choir_session=token-'+u}});
 push.subscribe('a',req('a'),sub);push.enqueue('a',1);await push.flush();assert.equal(sent.length,1);assert.equal(sent[0].url,'/?support=1');assert.equal(sent[0].body.includes('Вопрос'),false);
 push.enqueue('a',2);push.subscribe('b',req('b'),sub);await push.flush();assert.equal(sent.length,1);
 const restart=createSupportPush({db:f.db,origin:'https://choir.test',send:async()=>{throw {statusCode:410}}});assert.equal(push.publicKey,restart.publicKey);restart.enqueue('b',3);await restart.flush();assert.equal(f.db.prepare('SELECT count(*) n FROM support_subscriptions').get().n,0);
 push.subscribe('b',req('b'),sub);push.logout(req('a'));assert.equal(f.db.prepare('SELECT count(*) n FROM support_subscriptions').get().n,1);push.logout(req('b'));assert.equal(f.db.prepare('SELECT count(*) n FROM support_subscriptions').get().n,0);
});
