import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createTelegramAuth, digest, passwordMatches} from '../standalone/telegram-auth.mjs';
import {telegramRoutes, safeReturn} from '../standalone/telegram-pages.mjs';
import {scryptSync} from 'node:crypto';
const password = 'test-password-2026', encoded = 'salt:' + scryptSync(password, 'salt', 64).toString('hex');
const sender = {id:'123',chat:'123',username:'choir_test'};
function fixture(t, origin = 'https://choir.example.org') {
 const db = new DatabaseSync(':memory:');db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT,password TEXT,created_at TEXT);
 CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT REFERENCES accounts(id),expires INTEGER);
 CREATE TABLE choirs(id TEXT PRIMARY KEY,owner TEXT,state TEXT);`);
 for(const name of ['alice','bob'])db.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run(name,name+'@example.test',encoded,'today');
 db.prepare('INSERT INTO choirs VALUES(?,?,?)').run('my-choir','alice','{"members":["unchanged"]}');
 let clock = 1000000000;const sent=[];
 const session='session-token';db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(session),'alice',clock+3600000);
 const options={db,origin,secret:'test-only-key',send:async(method,data)=>sent.push({method,...data}),now:()=>clock};
 const auth=createTelegramAuth(options);
 t.after(()=>db.close());
 function bind(user='alice',tg=sender){const token=auth.issueLink(user,session);assert.ok(auth.startLink(token,tg));assert.equal(auth.confirmLink(token,tg),true);return token;}
 async function code(purpose='login',email='alice@example.test',browser='browser',ip='ip') {const token=auth.issueCode(email,purpose,browser,ip);await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));const msg=sent.findLast(x=>x.text?.includes('код '+(purpose==='reset'?'сброса':'входа')));return {token,code:msg?.text.match(/— (\d{6})/)[1],purpose,browser,ip};}
 return {db,auth,options,sent,session,bind,code,advance:ms=>clock+=ms};
}
test('Telegram links and verification messages use the configured installation origin',async t=>{
 const f=fixture(t,'https://custom.example.org:8443');f.bind();
 await f.auth.processUpdate({update_id:999,message:{from:{id:123},chat:{id:123,type:'private'},text:'/start'}});
 assert.equal(f.sent.at(-1).reply_markup.inline_keyboard[0][0].url,'https://custom.example.org:8443/');
 await f.code();assert.match(f.sent.at(-1).text,/custom\.example\.org:8443/);
});
test('Link needs valid session, private sender, explicit confirmation, and cannot be replayed or stolen',t=>{
 const f=fixture(t),token=f.auth.issueLink('alice',f.session);
 assert.equal(f.auth.link('alice'),undefined);
 assert.equal(f.auth.confirmLink(token,sender),false);
 assert.equal(f.auth.startLink(token,sender),'alice@example.test');
 assert.equal(f.auth.startLink(token,{...sender,id:'456',chat:'456'}),null);
 assert.equal(f.auth.confirmLink(token,{...sender,id:'456'}),false);
 assert.equal(f.auth.confirmLink(token,sender),true);
 assert.equal(f.auth.confirmLink(token,sender),false);
 assert.equal(f.auth.link('alice').telegram_id,'123');
 assert.equal(f.db.prepare('SELECT count(*) n FROM accounts').get().n,2);
 assert.equal(f.db.prepare('SELECT state FROM choirs').get().state,'{"members":["unchanged"]}');
 assert.throws(()=>f.auth.issueLink('alice',f.session));
});
test('Expired, superseded, logged-out links and duplicate Telegram identities are rejected',t=>{
 const f=fixture(t),old=f.auth.issueLink('alice',f.session),token=f.auth.issueLink('alice',f.session);
 assert.equal(f.auth.startLink(old,sender),null);f.advance(300001);assert.equal(f.auth.startLink(token,sender),null);
 const active=f.auth.issueLink('alice',f.session);f.auth.startLink(active,sender);f.db.prepare('DELETE FROM sessions').run();assert.equal(f.auth.confirmLink(active,sender),false);
 f.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(f.session),'alice',2000000000);f.bind();
 f.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest('bob-session'),'bob',2000000000);
 const other=f.auth.issueLink('bob','bob-session');assert.equal(f.auth.startLink(other,sender),null);assert.equal(f.auth.link('bob'),undefined);
});
test('Login code is hashed, browser-bound, purpose-bound and used once without changing choir data',async t=>{
 const f=fixture(t);f.bind();const before=f.db.prepare('SELECT * FROM choirs').all(),c=await f.code();
 assert.match(c.code,/^\d{6}$/);const row=f.db.prepare("SELECT * FROM auth_challenges WHERE purpose='login'").get();assert.notEqual(row.proof,c.code);assert.notEqual(row.id,c.token);
 assert.ok((await f.auth.verifyCode({...c,browser:'wrong'})).error);
 assert.ok((await f.auth.verifyCode({...c,purpose:'reset',password})).error);
 assert.equal((await f.auth.verifyCode(c)).accountId,'alice');assert.ok((await f.auth.verifyCode(c)).error);
 assert.deepEqual(f.db.prepare('SELECT * FROM choirs').all(),before);
});
test('Five incorrect attempts lock out the correct code and survive a service restart',async t=>{
 const f=fixture(t);f.bind();const c=await f.code(),bad=c.code==='000000'?'111111':'000000';
 for(let i=0;i<5;i++)assert.ok((await f.auth.verifyCode({...c,code:bad})).error);
 assert.ok((await createTelegramAuth(f.options).verifyCode(c)).error);
});
test('Expired codes, unlink and replacement codes revoke access',async t=>{
 const f=fixture(t);f.bind();const c=await f.code();f.advance(300001);assert.ok((await f.auth.verifyCode(c)).error);
 const c2=await f.code();f.advance(60001);const c3=await f.code();assert.ok((await f.auth.verifyCode(c2)).error);f.auth.unlink('alice');assert.ok((await f.auth.verifyCode(c3)).error);
});
test('Unknown and unlinked email return a challenge without sending messages; cooldown and account rate persist',async t=>{
 const f=fixture(t);const c=await f.code('login','unknown@example.test'),other=await f.code('login','bob@example.test');
 assert.equal(c.token.length,43);assert.equal(other.token.length,43);assert.equal(f.sent.length,0);
 assert.ok((await f.auth.verifyCode({...c,code:'000000'})).error);
 assert.equal(f.auth.issueCode('unknown@example.test','login','b','another-ip'),null);
 f.advance(60001);assert.ok(createTelegramAuth(f.options).issueCode('unknown@example.test','login','b','another-ip'));
});
test('Reset changes password, keeps account/choirs, revokes sessions and all earlier challenges, handles concurrent verification',async t=>{
 const f=fixture(t);f.bind();const before=f.db.prepare('SELECT * FROM choirs').all(),c=await f.code('reset');
 assert.ok((await f.auth.verifyCode({...c,password:'short'})).error);
 const results=await Promise.all([f.auth.verifyCode({...c,password:'new-password-2026'}),f.auth.verifyCode({...c,password:'racing-password-2026'})]);
 assert.equal(results.filter(x=>x.accountId).length,1);
 assert.equal(await passwordMatches(results[0].accountId?'new-password-2026':'racing-password-2026',f.db.prepare('SELECT password FROM accounts WHERE id=?').get('alice').password),true);
 assert.equal(await passwordMatches(password,f.db.prepare('SELECT password FROM accounts WHERE id=?').get('alice').password),false);
 assert.equal(f.db.prepare('SELECT count(*) n FROM sessions').get().n,0);assert.deepEqual(f.db.prepare('SELECT * FROM choirs').all(),before);
 assert.equal(f.auth.link('alice').telegram_id,'123');
});
test('Telegram webhook ignores groups, confirms private callback, and deduplicates repeated/concurrent updates',async t=>{
 const f=fixture(t),token=f.auth.issueLink('alice',f.session);
 const msg={update_id:1,message:{text:'/start link_'+token,from:{id:123,username:'choir_test'},chat:{type:'group',id:-123}}};
 await f.auth.processUpdate(msg);assert.equal(f.sent.length,0);
 const privateMsg={update_id:2,message:{...msg.message,chat:{type:'private',id:123}}};
 await Promise.all([f.auth.processUpdate(privateMsg),f.auth.processUpdate(privateMsg)]);assert.equal(f.sent.length,1);assert.equal(f.auth.link('alice'),undefined);
 const cb={update_id:3,callback_query:{id:'callback',data:'link_'+token,from:{id:123,username:'choir_test'},message:privateMsg.message}};
 await f.auth.processUpdate(cb);assert.equal(f.auth.link('alice').telegram_id,'123');const count=f.sent.length;
 await f.auth.processUpdate(cb);assert.equal(f.sent.length,count);
});
test('Delivery failure invalidates code and never exposes transport errors',async t=>{
 const f=fixture(t);f.bind();const auth=createTelegramAuth({...f.options,send:async()=>{throw new Error('fake unavailable')}});
 const token=auth.issueCode('alice@example.test','login','browser','ip');await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.db.prepare('SELECT used FROM auth_challenges WHERE id=?').get(digest(token)).used,1);
});
test('HTTP forms require authentication and password for linking; browser code flow redirects with safe return path',async t=>{
 const f=fixture(t);let identity=null;
 const routes=telegramRoutes({db:f.db,auth:f.auth,enabled:true,username:'TestBot',current:()=>identity,secure:true,createSession:(id,back)=>new Response(null,{status:303,headers:{Location:back,'Set-Cookie':'logged-in='+id}})});
 async function call(path,values,cookie=''){const req={method:values?'POST':'GET',headers:{cookie},socket:{remoteAddress:'ip'}};return routes(req,new URL(path,'https://example.test'),Buffer.from(new URLSearchParams(values).toString()));}
 assert.equal((await call('/auth/telegram')).status,303);identity={userId:'alice'};
 assert.equal((await call('/auth/telegram/link',{password:'incorrect-password'})).status,400);
 const r=await call('/auth/telegram/link',{password},'choir_session='+f.session);assert.equal(r.status,200);
 const token=(await r.text()).match(/start=link_([A-Za-z0-9_-]{43})/)[1];f.auth.startLink(token,sender);f.auth.confirmLink(token,sender);
 const c=await call('/auth/telegram/code',{email:'alice@example.test',purpose:'login',return_to:'//evil.test'});const cookie=c.headers.get('set-cookie').split(';')[0];assert.ok(c.headers.get('set-cookie').includes('HttpOnly; SameSite=Strict'));
 const html=await c.text(),challenge=html.match(/name="challenge" value="([^"]+)"/)[1];await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
 const code=f.sent.findLast(x=>x.text?.includes('код входа')).text.match(/— (\d{6})/)[1];
 assert.equal((await call('/auth/telegram/verify',{purpose:'login',challenge,code})).status,400);
 const done=await call('/auth/telegram/verify',{purpose:'login',challenge,code,return_to:'//evil.test'},cookie);assert.equal(done.status,303);assert.equal(done.headers.get('location'),'/');
 for(const path of ['//evil','/\\evil','/\r\nevil'])assert.equal(safeReturn(path),'/');
});

test('Administrative password recovery also revokes pending Telegram requests',async t=>{
 const {mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{spawnSync}=await import('node:child_process');
 const dir=mkdtempSync(join(tmpdir(),'choir-admin-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const db=new DatabaseSync(join(dir,'choir.sqlite'));t.after(()=>db.close());
 db.exec('CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT,password TEXT); CREATE TABLE sessions(token TEXT PRIMARY KEY,user_id TEXT,expires INTEGER);');
 db.prepare('INSERT INTO accounts VALUES(?,?,?)').run('a','a@example.test',encoded);
 db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('session','a',Date.now()+3600000);
 const auth=createTelegramAuth({db,secret:'test-only',send:async()=>{}});auth.issueLink('a','session');
 const result=spawnSync(process.execPath,['standalone/admin.mjs','reset-password','a@example.test'],{env:{...process.env,DATA_DIR:dir},input:'admin-new-password-2026',encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,0);
 assert.equal(db.prepare('SELECT used FROM auth_challenges').get().used,1);
 assert.equal(await passwordMatches('admin-new-password-2026',db.prepare('SELECT password FROM accounts').get().password),true);
});

test('Blocked chats and expired callback responses do not poison the update queue',async t=>{
 const f=fixture(t);let calls=0;const auth=createTelegramAuth({...f.options,send:async()=>{calls++;const e=new Error('Forbidden');e.apiCode=403;throw e}});
 const update={update_id:33,message:{text:'/start',from:{id:123},chat:{id:123,type:'private'}}};
 await auth.processUpdate(update);await auth.processUpdate(update);assert.equal(calls,1);
 assert.ok(f.db.prepare('SELECT 1 FROM telegram_updates WHERE id=33').get());
});
