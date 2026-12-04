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
test('A fully closed collective is absent from the sidebar and denies every direct read',async()=>{
 const f=fixture();try{
  const before=f.row();
  assert.deepEqual((await f.call('choirs')).data.choirs,[]);
  for(const path of ['choirs/c','choirs/c/export','choirs/c/stats','choirs/c/assistants'])assert.equal((await f.call(path)).status,403,path);
  assert.deepEqual(f.row(),before);
 }finally{f.db.close()}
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
  assert.equal((await f.call('join',{token},'helper')).status,403);assert.deepEqual(JSON.parse(f.row().state).editorPermissions.helper,permissionsAt('none'));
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

test('One invitation joins only the selected owner collectives with independent permissions',async()=>{
 const f=fixture(permissionsAt('view'));try{
  const make=(name,user='owner')=>f.call('choirs',{collectiveType:'choir',name},user).then(r=>r.data.id);
  const read=await make('Для просмотра'),write=await make('Для правки'),foreign=await make('Другой владелец','elsewhere');
  const grants={[read]:permissionsAt('view'),[write]:{...permissionsAt('none'),members:'edit'}};
  const invite=(collectives)=>f.command('invite',{enabled:true,label:'Нина',collectives},'owner');
  for(const invalid of [{...grants,[foreign]:permissionsAt('view')},{[read]:{attendance:'edit'}},{}])assert.equal((await invite(invalid)).status,400);
  assert.equal((await invite(grants)).status,200);
  const token=JSON.parse(f.row().state).invite;
  const joined=await f.call('join',{token},'nina');assert.equal(joined.status,200);assert.ok([read,write].includes(joined.data.id));
  assert.equal((await f.call('join',{token},'another')).status,404);
  const visible=await f.call('choirs',null,'nina');assert.deepEqual(visible.data.choirs.map(c=>c.id).sort(),[read,write].sort());
  assert.equal((await f.call('choirs/c',null,'nina')).status,403);
  const doc=id=>f.call('choirs/'+id,null,'nina').then(r=>r.data);
  const member=async id=>f.call('choirs/'+id+'/command',{id:crypto.randomUUID(),type:'member',revision:(await doc(id)).revision,payload:{name:'Участник',voice:'Бас',from:'2026-11-25',level:'main'}},'nina');
  assert.equal((await member(read)).status,403);assert.equal((await member(write)).status,200);
  assert.deepEqual((await doc(read)).access,grants[read]);assert.deepEqual((await doc(write)).access,grants[write]);
  assert.equal((await f.call('choirs/'+read+'/assistants',null,'nina')).status,403);
 }finally{f.db.close()}
});

test('Owner can grant, close, reopen or remove a helper across collectives; other owners remain isolated',async()=>{
 const f=fixture();try{
  const other=(await f.call('choirs',{collectiveType:'choir',name:'Второй'},'owner')).data.id;
  const foreign=(await f.call('choirs',{collectiveType:'choir',name:'Чужой'},'outsider')).data.id;
  const path='choirs/'+other+'/assistants';
  const directory=()=>f.call(path,null,'owner').then(r=>r.data);
  const update=(before,grants,remove=false)=>f.call(path,{userId:'helper',before,grants,label:'Мария',remove},'owner');
  const before=(await directory()).helpers[0];
  assert.equal((await update(before,{[foreign]:permissionsAt('edit')})).status,400);
  const grants={c:permissionsAt('view'),[other]:permissionsAt('edit')};
  assert.equal((await update(before,grants)).status,200);
  assert.equal((await update(before,{})).status,409);
  assert.deepEqual((await f.call('choirs/'+other)).data.access,grants[other]);
  assert.deepEqual((await f.call('choirs/c')).data.access,grants.c);
  assert.equal((await update((await directory()).helpers[0],{})).status,200);
  assert.deepEqual((await f.call('choirs')).data.choirs,[]);
  assert.equal((await f.call('choirs/'+other+'/export')).status,403);
  assert.equal((await update((await directory()).helpers[0],{[other]:permissionsAt('view')})).status,200);
  assert.deepEqual((await f.call('choirs')).data.choirs.map(c=>c.id),[other]);
  assert.equal((await update((await directory()).helpers[0],{},true)).status,200);
  assert.deepEqual((await directory()).helpers,[]);
  assert.equal((await f.call('choirs/'+other)).status,403);
 }finally{f.db.close()}
});

test('A choir with more than twenty assistants accepts new helpers without changing existing roles',async()=>{
 const f=fixture();try{
  const existing=Array.from({length:25},(_,i)=>'h'+i);
  const s=initial('Хор');s.editors=existing;s.editorPermissions={h0:{...permissionsAt('none'),singing:'edit'}};
  f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(s),'c');
  const rights={...permissionsAt('none'),repertoire:'view',attendance:'edit'};
  await f.command('invite',{enabled:true,collectives:{c:rights}},'owner');
  assert.equal((await f.call('join',{token:JSON.parse(f.row().state).invite},'new-helper')).status,200);
  const state=JSON.parse(f.row().state);
  assert.deepEqual(state.editors,[...existing,'new-helper']);
  assert.deepEqual(state.editorPermissions,{...s.editorPermissions,'new-helper':rights});
  assert.equal((await f.call('choirs/c/assistants',null,'owner')).data.helpers.length,26);
 }finally{f.db.close()}
});

test('Independent outstanding links keep their roles through editing, cancellation and concurrent redemption',async()=>{
 const f=fixture();try{
  const other=(await f.call('choirs',{collectiveType:'choir',name:'Капелла'},'owner')).data.id;
  const directory=async()=>(await f.call('choirs/'+other+'/assistants',null,'owner')).data;
  const a={...permissionsAt('none'),repertoire:'view',singing:'edit'},b={...permissionsAt('none'),attendance:'edit'};
  // First link predates the multi-collective format.
  await f.command('invite',{enabled:true,label:'Анна',permissions:a},'owner');
  await f.command('invite',{enabled:true,label:'Борис',collectives:{c:b,[other]:a}},'owner');
  await f.command('invite',{enabled:true,label:'Отменить',collectives:{[other]:b}},'owner');
  let {invites}=await directory();assert.equal(invites.length,3);
  const [cancel,boris,anna]=invites;
  assert.deepEqual(anna.grants,{c:a});
  const edit=(before,enabled,collectives=before.grants)=>f.command('invite',{token:before.token,before,enabled,label:before.label,collectives},'owner');
  assert.equal((await edit(boris,true,{c:a,[other]:b})).status,200);
  assert.equal((await edit(boris,false)).status,409);
  assert.equal((await edit(cancel,false)).status,200);
  assert.equal((await f.call('join',{token:cancel.token},'third')).status,404);
  invites=(await directory()).invites;assert.deepEqual(invites.map(i=>i.token),[boris.token,anna.token]);
  const joined=await Promise.all([[anna,'anna'],[boris,'boris']].map(([i,id])=>f.call('join',{token:i.token},id)));
  assert.deepEqual(joined.map(r=>r.status),[200,200]);assert.deepEqual((await directory()).invites,[]);
  assert.deepEqual((await f.call('choirs/c',null,'anna')).data.access,a);
  assert.equal((await f.call('choirs/'+other,null,'anna')).status,403);
  assert.deepEqual((await f.call('choirs/c',null,'boris')).data.access,a);
  assert.deepEqual((await f.call('choirs/'+other,null,'boris')).data.access,b);
  assert.equal((await f.call('join',{token:anna.token},'third')).status,404);
  assert.deepEqual((await f.call('choirs/c/assistants',null,'anna')).status,403);
 }finally{f.db.close()}
});

test('Concurrent acceptances of one multi-collective invitation grant every collective to exactly one account',async()=>{
 const f=fixture();try{
  const other=(await f.call('choirs',{collectiveType:'choir',name:'Второй'},'owner')).data.id;
  const grants={c:permissionsAt('view'),[other]:permissionsAt('edit')};
  await f.command('invite',{enabled:true,collectives:grants},'owner');
  const token=JSON.parse(f.row().state).invite,users=['one','two'];
  const results=await Promise.all(users.map(user=>f.call('join',{token},user)));
  const won=results.findIndex(r=>r.status===200);assert.notEqual(won,-1);
  assert.ok([404,409].includes(results[1-won].status));
  for(const [i,user] of users.entries())assert.equal((await f.call('choirs',null,user)).data.choirs.length,i===won?2:0);
 }finally{f.db.close()}
});


test('Closing and reopening one choir preserves its section choices and other helpers across reloads',async()=>{
 const f=fixture();try{
  const id=(await f.call('choirs',{collectiveType:'choir',name:'Второй'},'owner')).data.id;
  const none=permissionsAt('none'),roles={...none,repertoire:'edit',singing:'view'};
  const visible={...none,attendance:'edit'};
  await f.command('invite',{enabled:true,label:'Ирина',collectives:{c:visible,[id]:none},pausedGrants:{[id]:roles}},'owner');
  assert.equal((await f.call('join',{token:JSON.parse(f.row().state).invite},'irina')).status,200);
  const directory=()=>f.call('choirs/c/assistants',null,'owner').then(r=>r.data);
  const update=async(grants,pausedGrants)=>{
   const before=(await directory()).helpers.find(h=>h.id==='irina');
   return f.call('choirs/'+id+'/assistants',{userId:'irina',label:'Ирина',before,grants,pausedGrants,remove:false},'owner');
  };
  assert.equal((await f.call('choirs/'+id,null,'irina')).status,403);
  let helper=(await directory()).helpers.find(h=>h.id==='irina');
  assert.deepEqual(helper.pausedGrants,{[id]:roles});
  assert.equal((await update({...helper.grants,[id]:roles},{})).status,200);
  assert.deepEqual((await f.call('choirs/'+id,null,'irina')).data.access,roles);
  const third=(await f.call('choirs',{collectiveType:'choir',name:'Новый коллектив'},'owner')).data.id;
  assert.equal((await f.call('choirs/'+third,null,'irina')).status,403);
  assert.equal((await update({c:none,[id]:roles},{c:visible})).status,200);
  helper=(await directory()).helpers.find(h=>h.id==='irina');
  assert.deepEqual(helper.pausedGrants,{c:visible});assert.deepEqual(helper.grants[id],roles);
  assert.deepEqual((await directory()).helpers.find(h=>h.id==='helper').grants,{c:none});
  assert.equal((await update(helper.grants,{[third]:{attendance:'edit'}})).status,400);
 }finally{f.db.close()}
});
