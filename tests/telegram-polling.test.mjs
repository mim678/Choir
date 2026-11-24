import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {pollTelegram} from '../standalone/telegram-polling.mjs';
test('Polling resumes persisted offset, retries failed updates and never acknowledges unprocessed updates',async()=>{
 const db=new DatabaseSync(':memory:');let run=true,failed=false,calls=[],processed=[];
 try{
 await pollTelegram({db,running:()=>run,wait:async()=>{},call:async(method,args)=>{
  if(method==='getWebhookInfo')return {url:''};calls.push(args.offset);
  if(args.offset===0)return [{update_id:10},{update_id:11}];
  if(args.offset===11)return [{update_id:11}];run=false;return [];
 },processUpdate:async u=>{if(u.update_id===11&&!failed){failed=true;throw Error('temporary handler failure')}processed.push(u.update_id)}});
 assert.deepEqual(processed,[10,11]);assert.deepEqual(calls,[0,11,12]);
 assert.equal(db.prepare('SELECT next_update FROM telegram_delivery').get().next_update,12);
 assert.equal(db.prepare('SELECT last_error FROM telegram_delivery').get().last_error,null);
 run=true;calls=[];
 await pollTelegram({db,running:()=>run,call:async(method,args)=>{if(method==='getWebhookInfo')return {url:''};calls.push(args.offset);run=false;return []},processUpdate:async()=>assert.fail('no new updates')});
 assert.deepEqual(calls,[12]);
 }finally{db.close()}
});
test('Polling refuses an active webhook without deleting it or consuming updates',async()=>{
 const db=new DatabaseSync(':memory:');let run=true;const calls=[];
 try{
 await pollTelegram({db,running:()=>run,wait:async()=>{run=false},call:async method=>{calls.push(method);return {url:'https://another.example/webhook'}},processUpdate:async()=>assert.fail()});
 assert.deepEqual(calls,['getWebhookInfo']);assert.match(db.prepare('SELECT last_error FROM telegram_delivery').get().last_error,/Webhook is still configured/);
 }finally{db.close()}
});
