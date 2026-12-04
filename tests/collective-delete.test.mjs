import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleApi} from '../lib/api.ts';
import {deleteCollective} from '../lib/delete-collective.mjs';
import {initial} from '../lib/domain.mjs';
import {permissionsAt} from '../lib/permissions.mjs';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {createTableImports} from '../standalone/table-import-service.mjs';

const view=permissionsAt('view'),none=permissionsAt('none'),confirmation={confirmed:true,revision:7};
const token=()=>crypto.randomUUID()+crypto.randomUUID();

function setup(t,{imports=false}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const migration of ['0000_graceful_wasp','0001_song_dictionaries','0002_singing_dictionaries'])
  db.exec(readFileSync(new URL('../drizzle/'+migration+'.sql',import.meta.url),'utf8'));
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE accounts(id TEXT PRIMARY KEY); INSERT INTO accounts VALUES('owner'),('other')");
 const service=imports?createTableImports({db,current:()=>({userId:'owner'}),workerToken:'test-worker'}):null;
 const removed=initial('Удаляемый коллектив');removed.editors=['helper'];removed.share.enabled=true;removed.invite=token();
 removed.members=[{id:'person',name:'Участник',voice:'Бас',history:[]}];
 const sibling=initial('Второй коллектив'),multi=token(),discard=token(),unrelated=token();
 sibling.invite=multi;sibling.inviteLabel='Связанный';sibling.inviteCollectives={removed:view,sibling:view};
 sibling.pendingInvites={
  [discard]:{label:'Только удаляемый',collectives:{removed:view,sibling:none},pausedGrants:{sibling:view}},
  [unrelated]:{label:'Оставить',collectives:{sibling:view,removed:none},pausedGrants:{removed:view}}
 };
 const insert=db.prepare('INSERT INTO choirs VALUES(?,?,?,?,?)');
 for(const [id,owner,state] of [['removed','owner',removed],['sibling','owner',sibling],['foreign','other',initial('Чужой')]])
  insert.run(id,owner,JSON.stringify(state),7,'2026-01-01');
 for(const table of ['song_dictionaries','singing_dictionaries'])
  db.prepare('INSERT INTO '+table+' VALUES(?,?)').run('owner','["Личный справочник"]');
 const adapter=sqliteAdapter(db);
 const call=(method,path,user,body,headers={})=>handleApi(new Request('https://choir.test/api/'+path,{
  method,headers:{Origin:'https://choir.test',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})
 }),adapter,async()=>user?{userId:user}:null);
 const remove=(user='owner',body=confirmation,headers)=>call('DELETE','choirs/removed',user,body,headers);
 const row=id=>db.prepare('SELECT * FROM choirs WHERE id=?').get(id);
 return {db,adapter,call,remove,row,service,removed,sibling,multi,discard,unrelated};
}

test('delete requires the owner, explicit confirmation and the displayed revision',async t=>{
 const f=setup(t),before=f.row('removed'),neighbor=f.row('sibling');
 for(const [actor,payload,headers,status] of [
  [null,confirmation,{},401],['other',confirmation,{},403],['helper',confirmation,{},403],
  ['owner',confirmation,{'X-Choir-Account':'other'},401],['owner',confirmation,{Origin:'https://other.test'},403],
  ['owner',{revision:7},{},400],['owner',{confirmed:true},{},400],['owner',{confirmed:1,revision:7},{},400],
  ['owner',{...confirmation,revision:6},{},409],
 ]) assert.equal((await f.remove(actor,payload,headers)).status,status);
 assert.deepEqual(f.row('removed'),before);assert.deepEqual(f.row('sibling'),neighbor);
 assert.equal((await f.call('POST','choirs/removed','owner',confirmation)).status,404);
});

test('deletion removes collective files, jobs, receipts, link access and grants while other collectives and accounts survive',async t=>{
 const f=setup(t,{imports:true}),foreign=f.row('foreign');
 for(const choir of ['sibling','removed']){
  f.db.prepare('INSERT INTO table_import_jobs(id,account_id,choir_id,categories,status,messages,created_at,updated_at,lease,lease_until) VALUES(?,?,?,?,?,?,?,?,?,?)')
   .run(choir,'owner',choir,'["members"]','processing','[]',1,1,'held-lease',Date.now()+60000);
  for(const job of [null,choir])f.db.prepare('INSERT INTO table_import_uploads(id,account_id,choir_id,job_id,name,size,hash,data,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
   .run(choir+'-'+job,'owner',choir,job,'file.csv',1,'hash',Buffer.from('x'),1);
  f.db.prepare('INSERT INTO table_import_receipts VALUES(?,?,?)').run(choir,'receipt',choir);
  f.db.prepare('INSERT INTO table_import_notifications(id,account_id,choir_id,job_id,round,title,body,created_at) VALUES(?,?,?,?,1,?,?,1)')
   .run(choir,'owner',choir,choir,'title','body');
 }
 assert.equal((await f.remove()).status,200);
 assert.equal((await f.remove()).status,404);assert.equal(f.row('removed'),undefined);assert.deepEqual(f.row('foreign'),foreign);
 for(const table of ['table_import_uploads','table_import_jobs','table_import_notifications','table_import_receipts']){
  const rows=f.db.prepare('SELECT choir_id FROM '+table).all();
  assert.deepEqual(rows.map(row=>row.choir_id),table==='table_import_uploads'?['sibling','sibling']:['sibling']);
 }
 const expiredLease=await f.service.internal({method:'POST',headers:{authorization:'Bearer test-worker'}},
  new URL('https://choir.test/internal/table-import/result'),Buffer.from(JSON.stringify({id:'removed',round:1,lease:'held-lease'})));
 assert.equal(expiredLease.status,409);
 for(const table of ['song_dictionaries','singing_dictionaries'])
  assert.equal(f.db.prepare('SELECT titles FROM '+table+' WHERE user_id=?').get('owner').titles,'["Личный справочник"]');
 for(const who of ['owner','helper'])assert.equal((await f.call('GET','choirs/removed',who)).status,404);
 assert.equal((await f.call('GET','public/'+f.removed.share.token,null)).status,404);
 for(const revoked of [f.removed.invite,f.discard])assert.equal((await f.call('POST','join','new-helper',{token:revoked})).status,404);
 assert.deepEqual((await (await f.call('GET','choirs','owner')).json()).choirs.map(c=>c.id),['sibling']);
 const sibling=f.row('sibling'),expected=structuredClone(f.sibling);
 delete expected.inviteCollectives.removed;delete expected.pendingInvites[f.discard];
 delete expected.pendingInvites[f.unrelated].collectives.removed;delete expected.pendingInvites[f.unrelated].pausedGrants.removed;
 assert.deepEqual(JSON.parse(sibling.state),expected);assert.equal(sibling.revision,8);
 for(const [link,user] of [[f.multi,'new-helper-1'],[f.unrelated,'new-helper-2']]){
  const joined=await f.call('POST','join',user,{token:link});assert.equal(joined.status,200);assert.equal((await joined.json()).id,'sibling');
 }
 assert.equal((await f.call('POST','choirs','owner',{name:'Новый',collectiveType:'orchestra'})).status,201);
});

test('a concurrent invitation change aborts deletion; a sibling write failure rolls back the document and its imports',async t=>{
 const f=setup(t,{imports:true}),before=f.row('removed');
 f.db.prepare('INSERT INTO table_import_receipts VALUES(?,?,?)').run('removed','receipt','job');
 const originalBatch=f.adapter.batch;
 f.adapter.batch=statements=>{
  f.db.exec("UPDATE choirs SET revision=revision+1 WHERE id='sibling'");
  return originalBatch(statements);
 };
 assert.equal((await f.remove()).status,409);
 assert.deepEqual(f.row('removed'),before);
 f.adapter.batch=originalBatch;
 f.db.exec("CREATE TRIGGER reject_change BEFORE UPDATE ON choirs BEGIN SELECT RAISE(ABORT,'rollback test'); END");
 await assert.rejects(deleteCollective(f.adapter,'removed','owner',7),/rollback test/);
 assert.deepEqual(f.row('removed'),before);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM table_import_receipts').get().n,1);
});

test('an invitation save that loses its target during validation cannot publish a dangling link',async t=>{
 const f=setup(t),source=initial('Второй коллектив');
 f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(source),'sibling');
 const before=f.row('sibling'),prepare=f.adapter.prepare;
 f.adapter.prepare=sql=>{
  const statement=prepare(sql);
  if(sql.startsWith('UPDATE choirs SET state=?,revision=revision+1')){
   const run=statement.run;
   statement.run=async()=>{assert.equal((await f.remove()).status,200);return run()};
  }
  return statement;
 };
 const res=await f.call('POST','choirs/sibling/command','owner',{
  id:'new-invite',revision:7,type:'invite',payload:{enabled:true,collectives:{removed:view}}
 });
 assert.equal(res.status,409);assert.equal(f.row('removed'),undefined);assert.deepEqual(f.row('sibling'),before);
});
