import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleApi} from '../lib/api.ts';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {initial,applyCommand,calendar,eventDeletionSnapshot} from '../lib/domain.mjs';
import {permissionsAt,accessFor,visibleState,commandAllowed} from '../lib/permissions.mjs';
function fixture(access=permissionsAt('none')){
 const db=new DatabaseSync(':memory:');for(const f of ['0000_graceful_wasp','0001_song_dictionaries','0002_singing_dictionaries'])db.exec(readFileSync(new URL('../drizzle/'+f+'.sql',import.meta.url),'utf8'));
 const s=initial('Хор');s.editors=['helper'];s.editorPermissions={helper:access};
 s.members=[{id:'m',name:'Имя',voice:'Бас',history:[{from:'2020-01-01',status:'active',level:'main',reason:'Личная причина'}]}];
 s.events=[{id:'e',date:'2026-01-02',time:'19:00',kind:'rehearsal',status:'held',title:'Спевка'}];s.marks={e:{m:['present',false,null]}};
 s.repertoire={meetings:[{id:'r',eventId:'e',date:'2026-01-02',kind:'rehearsal',participation:'yes',notes:'Только хор',items:[{id:'i',title:'Хоровая песня',rehearsedBy:'Иван',conductedBy:''}],version:1}],titles:[],imports:[]};
 s.singing={days:[{id:'s',date:'2026-01-02',items:[{id:'i',value:'Песня общины'}],version:1}],regents:[],pianists:[]};
 db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run('c','owner',JSON.stringify(s),'2026-01-01');const adapter=sqliteAdapter(db);
 const row=()=>db.prepare('SELECT * FROM choirs').get();
 async function call(path,body,user='helper'){const res=await handleApi(new Request('https://choir.test/api/'+path,{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})}),adapter,async()=>({userId:user}));return {status:res.status,data:await res.json()}}
 const command=(type,payload={},user='helper',extra={})=>call('choirs/c/command',{id:crypto.randomUUID(),revision:row().revision,type,payload,...extra},user);
 return {db,s,row,call,command};
}
test('No-access projection and export omit protected content and secrets, stats route is denied',async()=>{
 const f=fixture();try{const before=f.row();for(const path of ['choirs/c','choirs/c/export']){const r=await f.call(path);assert.equal(r.status,200);const data=JSON.stringify(r.data);for(const text of ['Имя','Личная причина','Хоровая песня','Песня общины',f.s.share.token])assert.ok(!data.includes(text),text);assert.deepEqual(r.data.state?.marks||r.data.marks,{})}assert.equal((await f.call('choirs/c/stats')).status,403);assert.deepEqual(f.row(),before)}finally{f.db.close()}
});
test('Each viewing grant reveals only its section and required calendar/roster context',async()=>{
 for(const section of ['attendance','members','repertoire','singing','statistics']){
  const f=fixture({...permissionsAt('none'),[section]:'view'});try{
   const response=(await f.call('choirs/c')).data;if(section==='statistics')assert.equal(response.availableFrom,'2026-01-02');const doc=response.state,archive=(await f.call('choirs/c/export')).data;
   assert.equal(!!doc.repertoire,section==='repertoire');assert.equal(!!doc.singing,section==='singing');assert.equal(Object.keys(doc.marks).length>0,section==='attendance');
   assert.equal(doc.members.length>0,['members','attendance'].includes(section));
   if(section==='attendance')assert.equal(doc.members[0].history[0].reason,undefined);
   const stats=await f.call('choirs/c/stats');assert.equal(stats.status,section==='statistics'?200:403);
   assert.equal(!!archive.statistics,section==='statistics');assert.equal(JSON.stringify(archive).includes('Хоровая песня'),section==='repertoire');assert.equal(JSON.stringify(archive).includes('Песня общины'),section==='singing');
  }finally{f.db.close()}
 }
});
test('All mutation families deny none/view at API and domain, including idempotent replay',async()=>{
 const commands={marks:{eventId:'e',changes:[]},member:{},memberEdit:{},phase:{},event:{},eventStatus:{},eventDelete:{},repertoireSave:{},repertoireDelete:{},repertoireTitleRename:{},conductorAdd:{},conductorEdit:{},conductorDelete:{},singingSave:{},singingDelete:{},singingPersonAdd:{},singingPersonRemove:{},settings:{},schedule:{},share:{},invite:{},editorAccess:{},revokeEditor:{},import:{},repertoireImport:{}};
 for(const level of ['none','view']){const f=fixture(permissionsAt(level));try{const before=f.row();for(const [type,payload]of Object.entries(commands)){assert.equal((await f.command(type,payload)).status,403,type);assert.throws(()=>applyCommand(f.s,{id:'x',type,payload},'helper',false),e=>e.status===403)}assert.deepEqual(f.row(),before)}finally{f.db.close()}}
});
test('Requested mixed grants allow repertoire and singing while attendance is view-only; repertoire lifecycle preserves attendance; moving linked dates denied',async()=>{
 const f=fixture({...permissionsAt('none'),attendance:'view',repertoire:'edit',singing:'edit'});try{
  assert.equal((await f.command('marks',{eventId:'e',changes:[{memberId:'m',before:['present',false,null],value:['absent',false,null]}]})).status,403);
  const meeting=structuredClone(f.s.repertoire.meetings[0]);meeting.items[0].title='Новое произведение';
  assert.equal((await f.command('repertoireSave',{meeting,beforeVersion:1})).status,200);
  const after=f.row(),originalEvents=JSON.parse(after.state).events;
  assert.equal((await f.command('repertoireSave',{meeting:{...meeting,date:'2026-01-03'},beforeVersion:2})).status,409);assert.deepEqual(f.row(),after);
  const created={...meeting,id:'new',eventId:undefined,date:'2026-01-03'};
  assert.equal((await f.command('repertoireSave',{meeting:created,beforeVersion:null})).status,200);
  assert.deepEqual(JSON.parse(f.row().state).events,originalEvents,'new repertoire does not write attendance');
  assert.equal((await f.command('repertoireDelete',{meetingId:'r',beforeVersion:2})).status,200);
  assert.deepEqual(JSON.parse(f.row().state).events,originalEvents,'deleting repertoire retains attended event');
  assert.deepEqual(JSON.parse(f.row().state).marks,f.s.marks);
  assert.equal((await f.command('singingSave',{day:{id:'s',date:'2026-01-02',regent:'',pianist:'',items:[{id:'i',value:'Новая общая'}]},beforeVersion:1})).status,200);
  assert.deepEqual(JSON.parse(f.row().state).marks,f.s.marks);
 }finally{f.db.close()}
});
test('Every edit grant is isolated from other mutation sections',()=>{
 const types={attendance:'marks',members:'memberEdit',repertoire:'conductorAdd',singing:'singingSave'};
 for(const section of Object.keys(types))for(const [target,type]of Object.entries(types)){
  const s={editorPermissions:{helper:{...permissionsAt('none'),[section]:'edit'}}};assert.equal(commandAllowed(s,type,{},'helper'),target===section);
 }
});
test('API deletion requires both linked sections and rejects stale confirmations and revisions',async()=>{
 const f=fixture({...permissionsAt('none'),attendance:'edit'});try{
  const before=f.row(),event=calendar(f.s,'2026-01-02','2026-01-02')[0],payload={eventId:'e',before:eventDeletionSnapshot(f.s,event)};
  assert.equal((await f.command('eventDelete',payload)).status,403);assert.deepEqual(f.row(),before);
  assert.equal((await f.command('eventStatus',{eventId:'e',status:'planned'},'owner')).status,200);
  assert.equal((await f.command('eventDelete',payload,'owner')).status,409);
  const current=JSON.parse(f.row().state);payload.before=eventDeletionSnapshot(current,calendar(current,event.date,event.date)[0]);
  assert.equal((await f.command('eventDelete',payload,'owner',{revision:0})).status,409);
  assert.equal((await f.command('eventDelete',payload,'owner')).status,200);
  assert.deepEqual(calendar(JSON.parse(f.row().state),event.date,event.date),[]);
 }finally{f.db.close()}
});
test('Invitations freeze selected grants; join is one-use, existing helper cannot elevate; owner cannot be restricted',async()=>{
 const f=fixture();try{
  const rights={...permissionsAt('view'),repertoire:'edit',singing:'edit',members:'none'};
  assert.equal((await f.command('invite',{enabled:true,permissions:rights,label:'Мария'},'owner')).status,200);
  let state=JSON.parse(f.row().state),token=state.invite;
  assert.equal((await f.call('join',{token},'helper')).status,200);assert.deepEqual(JSON.parse(f.row().state).editorPermissions.helper,permissionsAt('none'));
  assert.equal((await f.call('join',{token},'new-helper')).status,200);state=JSON.parse(f.row().state);assert.deepEqual(state.editorPermissions['new-helper'],rights);assert.equal(state.editorLabels['new-helper'],'Мария');assert.equal(state.invite,null);
  assert.equal((await f.call('join',{token},'another')).status,404);
  assert.equal((await f.command('editorAccess',{userId:'helper',permissions:rights,label:'Иван'},'owner')).status,200);
  assert.equal((await f.call('choirs/c')).data.access.repertoire,'edit');
  assert.equal((await f.command('editorAccess',{userId:'helper',permissions:permissionsAt('none')},'owner')).status,200);
  assert.equal((await f.command('conductorAdd',{name:'Запрещено'})).status,403);
  assert.equal((await f.command('revokeEditor',{userId:'helper'},'owner')).status,200);assert.equal((await f.call('choirs/c')).status,403);
  assert.deepEqual((await f.call('choirs/c',null,'owner')).data.access,permissionsAt('edit'));
 }finally{f.db.close()}
});
test('Legacy helpers retain access; malformed grants fail closed and permission schema rejects unknown fields',async()=>{
 assert.deepEqual(accessFor({},'old'),permissionsAt('edit'));assert.deepEqual(accessFor({editorPermissions:{h:{attendance:'edit'}}},'h'),permissionsAt('none'));
 const f=fixture();try{assert.equal((await f.command('invite',{enabled:true,permissions:{...permissionsAt('view'),extra:'edit'}},'owner')).status,400);assert.equal((await f.command('editorAccess',{userId:'helper',permissions:{attendance:'edit'}},'owner')).status,400)}finally{f.db.close()}
});
