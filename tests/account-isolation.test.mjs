import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleApi} from '../lib/api.ts';
import {initial,applyCommand} from '../lib/domain.mjs';
import {conductorNames,repertoireStatistics} from '../lib/repertoire-statistics.mjs';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {createTableImports} from '../standalone/table-import-service.mjs';

function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 for(const file of ['0000_graceful_wasp','0001_song_dictionaries','0002_singing_dictionaries'])db.exec(readFileSync(new URL('../drizzle/'+file+'.sql',import.meta.url),'utf8'));
 db.exec('CREATE TABLE accounts(id TEXT PRIMARY KEY)');
 const states={};
 for(const user of ['alice','bob']){
  db.prepare('INSERT INTO accounts VALUES(?)').run(user);
  const s=initial('Choir '+user);s.conductors=['Conductor '+user];s.editors=[];
  s.members=[{id:'member',name:'Member '+user,voice:'Бас',history:[{from:'2020-01-01',status:'active',level:'main',reason:'Reason '+user}]}];
  s.events=[{id:'event',date:'2026-01-01',time:'19:00',title:'Спевка',kind:'rehearsal',status:'held'}];s.marks={event:{member:['present',false,null]}};
  s.repertoire={meetings:[{id:'meeting',eventId:'event',date:'2026-01-01',kind:'rehearsal',version:1,items:[{id:'song',title:'Song '+user,rehearsedBy:'Conductor '+user,conductedBy:''}]}]};
  s.singing={regents:['Regent '+user],pianists:['Pianist '+user],days:[{id:'service',date:'2026-01-01',items:[{id:'item',value:'Singing '+user}]}]};
  states[user]=s;db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run('choir-'+user,user,JSON.stringify(s),'2026-01-01');
 }
 const adapter=sqliteAdapter(db);
 const snapshot=()=>['choirs','song_dictionaries','singing_dictionaries'].map(table=>db.prepare('SELECT * FROM '+table).all());
 const call=async(user,path,body,headers={})=>{
  const res=await handleApi(new Request('https://choir.test/api/'+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})}),adapter,async()=>user?{userId:user}:null);
  return {status:res.status,data:await res.json(),cache:res.headers.get('cache-control')};
 };
 return {db,states,snapshot,call};
}
test('New choirs have no names or credits; adding one name cannot materialize defaults',()=>{
 const a=initial('First'),b=initial('Second');
 assert.deepEqual(conductorNames(a),[]);assert.deepEqual(repertoireStatistics(a,'2026','2026-11-24').conductors,[]);
 const next=applyCommand(a,{id:'add',type:'conductorAdd',payload:{name:'Дирижёр Полный'}},'owner');
 assert.deepEqual(conductorNames(next),['Дирижёр Полный']);assert.deepEqual(conductorNames(b),[]);
 const both=applyCommand(next,{id:'add2',type:'conductorAdd',payload:{name:'Дирижёр Первый'}},'owner');
 assert.deepEqual(new Set(conductorNames(both)),new Set(['Дирижёр Полный','Дирижёр Первый']));
 assert.deepEqual(conductorNames(JSON.parse(JSON.stringify(both))),conductorNames(both));
});
test('Independent accounts cannot read, export, measure or mutate another choir, even with known IDs',async t=>{
 const f=fixture(t),before=f.snapshot();
 for(const user of ['alice','bob']){
  const other=user==='alice'?'bob':'alice';
  const list=await f.call(user,'choirs');assert.deepEqual(list.data.choirs.map(c=>c.id),['choir-'+user]);
  for(const suffix of ['','/stats','/export']){
   const own=await f.call(user,'choirs/choir-'+user+suffix);assert.equal(own.status,200);assert.equal(own.cache,'no-store');assert.ok(!JSON.stringify(own.data).includes(other));
   const denied=await f.call(user,'choirs/choir-'+other+suffix);assert.equal(denied.status,403);assert.ok(!JSON.stringify(denied.data).includes(other));
   assert.equal((await f.call(null,'choirs/choir-'+user+suffix)).status,401);
  }
  for(const type of ['settings','schedule','member','memberEdit','phase','marks','event','eventStatus','eventDelete','repertoireSave','repertoireDelete','repertoireTitleRename','conductorAdd','conductorEdit','conductorDelete','singingSave','singingDelete','singingPersonAdd','singingPersonRemove','import','repertoireImport','invite','share','editorAccess','revokeEditor']){
   assert.equal((await f.call(user,'choirs/choir-'+other+'/command',{id:'known-operation',revision:0,type,payload:{userId:user,owner:user,choirId:'choir-'+user,name:'Changed'}})).status,403,type);
  }
  assert.equal((await f.call(user,'choirs/choir-'+user+'/command',{id:'foreign-id',revision:0,type:'memberEdit',payload:{memberId:'foreign-member',name:'Changed'}})).status,404);
 }
 assert.deepEqual(f.snapshot(),before);
});
test('Public access requires an enabled token, follows privacy projection and is revoked immediately',async t=>{
 const f=fixture(t),s=f.states.alice;
 assert.equal((await f.call(null,'public/'+s.share.token)).status,404);
 s.share.enabled=true;f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(s),'choir-alice');
 const shared=await f.call(null,'public/'+s.share.token);assert.equal(shared.status,200);
 for(const secret of ['bob','Member alice','Reason alice','Conductor alice','Regent alice','Pianist alice',s.share.token])assert.ok(!JSON.stringify(shared.data).includes(secret),secret);
 s.share.enabled=false;f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(s),'choir-alice');
 assert.equal((await f.call(null,'public/'+s.share.token)).status,404);
});
test('An old tab cannot read new account data or write under its session, including a shared choir',async t=>{
 const f=fixture(t),s=f.states.alice;s.editors=['bob'];f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(s),'choir-alice');
 const before=f.snapshot(),headers={'X-Choir-Account':'alice'};
 for(const path of ['me','choirs','choirs/choir-alice','choirs/choir-bob/export','choirs/choir-alice/stats'])assert.equal((await f.call('bob',path,null,headers)).status,401,path);
 assert.equal((await f.call('bob','choirs/choir-alice/command',{id:'stale-tab',revision:0,type:'conductorAdd',payload:{name:'Wrong account'}},headers)).status,401);
 assert.deepEqual(f.snapshot(),before);
 assert.equal((await f.call('alice','choirs/choir-alice',null,headers)).status,200);
});
test('Files, jobs, replies, worker leases and notifications are isolated between accounts',async t=>{
 const f=fixture(t),service=createTableImports({db:f.db,current:r=>({userId:r.headers.user}),workerToken:'test-worker',origin:'https://choir.test',parser:async()=>({cellCount:1,sheets:[{index:0,name:'Sheet',cells:[{cell:'A1',value:'Private alice'}]}]})});
 const call=async(user,path,body,headers={})=>{const r=await service.route({method:body?'POST':'GET',headers:{user,...headers}},new URL('https://choir.test/api/table-import'+path),Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body||{})));return {status:r.status,...await r.json()}};
 const file=(await call('alice','/uploads?choir=choir-alice&name=private.csv',Buffer.from('Private alice'))).file;
 assert.equal((await call('bob','/uploads?choir=choir-alice&name=other.csv',Buffer.from('Other'))).status,403);
 assert.equal((await call('bob','/jobs',{id:'foreign-file',choirId:'choir-bob',uploadIds:[file.id],categories:['members'],notes:''})).status,400);
 await call('bob','/uploads/delete',{id:file.id});assert.ok(f.db.prepare('SELECT 1 FROM table_import_uploads WHERE id=?').get(file.id));
 const submitted=await call('alice','/jobs',{id:'alice-job',choirId:'choir-alice',uploadIds:[file.id],categories:['members'],notes:'Private request'});assert.equal(submitted.status,201);
 const before=f.db.prepare('SELECT * FROM table_import_jobs').all();
 for(const action of ['/reply','/cancel'])assert.equal((await call('bob',action,{jobId:'alice-job',id:'bob-reply',text:'Changed',round:1})).status,404);
 assert.equal((await call('bob','?choir=choir-bob&job=alice-job')).status,404);
 assert.equal((await call('bob','?choir=choir-alice')).status,403);
 assert.deepEqual(f.db.prepare('SELECT * FROM table_import_jobs').all(),before);
 f.db.prepare('INSERT INTO table_import_notifications(id,account_id,choir_id,job_id,round,title,body,created_at) VALUES(?,?,?,?,1,?,?,1)').run('notice','alice','choir-alice','alice-job','Private title','Private reply');
 assert.deepEqual((await call('bob','/notifications')).notifications,[]);
 await call('bob','/notifications/read',{jobId:'alice-job'});assert.equal(f.db.prepare('SELECT read_at FROM table_import_notifications').get().read_at,null);
 assert.equal((await call('bob','/notifications',null,{'x-choir-account':'alice'})).status,401);
 const response=await service.internal({method:'POST',headers:{}},new URL('https://choir.test/internal/table-import/claim'),Buffer.from('{}'));assert.equal(response.status,403);
 const job=service.claim();assert.equal(job.context.name,'Choir alice');assert.ok(!JSON.stringify(job).includes('bob'));
 const rejected=await service.internal({method:'POST',headers:{authorization:'Bearer test-worker'}},new URL('https://choir.test/internal/table-import/result'),Buffer.from(JSON.stringify({...job,lease:'wrong',plan:{}})));assert.equal(rejected.status,409);
});
test('Member contacts are scoped to a choir even when two accounts use the same member ID and name',async t=>{
 const f=fixture(t);
 const contacts={alice:{phone:'+441632960101',birthday:'1980-02-29'},bob:{phone:'+441632960102',birthday:'1988-03-12'}};
 const name='Одинаковое имя';
 for(const user of ['alice','bob']){
  const path='choirs/choir-'+user;
  const command={id:'edit-contact',revision:0,type:'memberEdit',payload:{memberId:'member',name,voice:'Альт',...contacts[user]}};
  assert.equal((await f.call(user,path+'/command',command)).status,200);
 }
 for(const user of ['alice','bob']){
  const other=user==='alice'?'bob':'alice',path='choirs/choir-'+user;
  const doc=(await f.call(user,path)).data;
  const m=doc.state.members[0];
  assert.deepEqual([m.phone,m.birthday],[contacts[user].phone,contacts[user].birthday]);
  assert.equal((await f.call(other,path)).status,403);
  const write={id:'another-edit',type:'memberEdit',revision:doc.revision,payload:{memberId:'member',name,voice:'Альт',...contacts[other]}};
  assert.equal((await f.call(other,path+'/command',write)).status,403);
  assert.deepEqual((await f.call(user,path)).data.state.members,[m]);
  const s=doc.state;
  s.share.enabled=true;s.share.names=true;s.editors=['helper'];
  s.editorPermissions={helper:{attendance:'view',members:'none',statistics:'view',singing:'none',repertoire:'none'}};
  const save=()=>f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(s),'choir-'+user);
  save();
  for(const [actor,endpoint] of [[null,'public/'+s.share.token],['helper',path],['helper',path+'/stats'],['helper',path+'/export']]){
   const r=await f.call(actor,endpoint);assert.equal(r.status,200);
   for(const secret of [m.phone,m.birthday])assert.ok(!JSON.stringify(r.data).includes(secret));
  }
  s.editorPermissions.helper.members='view';save();
  assert.equal((await f.call('helper',path)).data.state.members[0].phone,m.phone);
  assert.equal((await f.call('helper',path+'/command',write)).status,403);
 }
});
