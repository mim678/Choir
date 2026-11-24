import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {scryptSync} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import net from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';

test('real auth preserves a pre-migration account, stores new English and manual German, and rejects cross-account writes',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'choir-languages-')),db=new DatabaseSync(path.join(dir,'choir.sqlite'));
 const password='Language-regression-password',salt='disposable-language-test';
 db.exec('CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,password TEXT NOT NULL,created_at TEXT NOT NULL)');
 db.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run('old-account','old@example.test',salt+':'+scryptSync(password,salt,64).toString('hex'),'2026-01-01T00:00:00Z');
 const old=db.prepare('SELECT * FROM accounts').get();
 const socket=net.createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
 const origin=`http://127.0.0.1:${port}`;let logs='';
 const child=spawn(process.execPath,['standalone/server.mjs'],{env:{PATH:process.env.PATH,DATA_DIR:dir,APP_ORIGIN:origin,PORT:String(port),COOKIE_SECURE:'false'},stdio:['ignore','pipe','pipe']});child.stdout.on('data',c=>logs+=c);child.stderr.on('data',c=>logs+=c);
 t.after(async()=>{if(child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}db.close();rmSync(dir,{recursive:true,force:true});});
 for(let i=0;i<100&&!logs.includes('Созвучие: порт');i++){assert.equal(child.exitCode,null,logs);await sleep(30);}assert.match(logs,/Созвучие: порт/);
 async function login(email,action='register',language){const response=await fetch(origin+'/auth/login',{method:'POST',redirect:'manual',headers:{Origin:origin,'Accept-Language':'en-US,en;q=0.9'},body:new URLSearchParams({email,password,action,...(language?{language}:{})})});assert.equal(response.status,303,await response.text());return response.headers.get('set-cookie').split(';')[0];}
 const oldCookie=await login('old@example.test','login');
 const me=async cookie=>(await fetch(origin+'/api/me',{headers:{Cookie:cookie,'Accept-Language':'en-US'}})).json();
 assert.equal((await me(oldCookie)).language,'ru');assert.deepEqual(db.prepare("SELECT * FROM accounts WHERE id='old-account'").get(),old);assert.equal(db.prepare("SELECT * FROM account_preferences WHERE account_id='old-account'").get(),undefined);
 const oldHtml=await(await fetch(origin,{headers:{Cookie:oldCookie,'Accept-Language':'en-US'}})).text();assert.match(oldHtml,/<html lang="ru">/);assert.match(oldHtml,/window.CHOIR_LANGUAGE="ru"/);
 const english=await login('english@example.test');assert.equal((await me(english)).language,'en');const german=await login('german@example.test','register','de');assert.equal((await me(german)).language,'de');
 async function preference(cookie,language,headers={}){return fetch(origin+'/api/preferences',{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json',...headers},body:JSON.stringify({language})});}
 assert.equal((await preference(oldCookie,'de')).status,200);assert.equal((await me(oldCookie)).language,'de');assert.equal((await me(english)).language,'en');
 assert.equal((await preference(english,'de',{'X-Choir-Account':'old-account'})).status,401);assert.equal((await preference(english,'de',{Origin:'https://other.test'})).status,403);assert.equal((await preference(english,'fr')).status,400);assert.equal((await me(english)).language,'en');
 assert.equal((await me(await login('old@example.test','login'))).language,'de');
 const error=await(await fetch(origin+'/api/choirs/missing',{headers:{Cookie:english}})).json();assert.equal(error.error,'Group not found');
});
