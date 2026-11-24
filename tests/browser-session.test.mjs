import test from 'node:test';
import assert from 'node:assert/strict';
import {accountFetch,setAccountScope,endAccountSession,checkAccountResponse} from '../lib/browser-session.mjs';

test('Browser requests carry the displayed account and reject responses after switching or expiry',async t=>{
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;setAccountScope('')});
 setAccountScope('alice');let headers;
 globalThis.fetch=async(path,options)=>{headers=options.headers;return new Response('{}')};
 assert.equal((await accountFetch('/api/me')).status,200);assert.equal(headers.get('x-choir-account'),'alice');
 let finish;globalThis.fetch=()=>new Promise(resolve=>{finish=resolve});
 const old=accountFetch('/api/choirs');setAccountScope('bob');finish(new Response('{"private":"alice"}'));await assert.rejects(old,e=>e.status===401);
 assert.throws(()=>checkAccountResponse(200,'alice'),e=>e.status===401);
 globalThis.fetch=async()=>new Response('{}',{status:401});await assert.rejects(accountFetch('/api/choirs'),e=>e.status===401);
 globalThis.fetch=()=>{throw Error('Must never send an ended session')};await assert.rejects(accountFetch('/api/choirs'),e=>e.status===401);
 setAccountScope('alice');endAccountSession();await assert.rejects(accountFetch('/api/choirs'),e=>e.status===401);
 setAccountScope('');globalThis.fetch=async()=>new Response('{}',{status:401});assert.equal((await accountFetch('/api/me')).status,401);
});
