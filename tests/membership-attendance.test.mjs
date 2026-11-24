import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {initial,applyCommand,phase,markable,statistics,publicReport,today,validateImport} from '../lib/domain.mjs';
import {handleApi} from '../lib/api.ts';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
const cmd=(s,type,payload)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'owner');
function fixture(){
 let s=initial('История');
 for(const name of ['Анна','Борис'])s=cmd(s,'member',{name,from:'2025-01-01'});
 for(const [date,eventId]of [['2025-01-10','before'],['2025-02-10','pause'],['2025-03-10','return'],['2025-04-10','left']]){s=cmd(s,'event',{date,eventId,time:'19:00'});s=cmd(s,'eventStatus',{eventId,status:'held'});}
 s=cmd(s,'marks',{eventId:'before',changes:[{memberId:s.members[0].id,value:['present',false,null]}]});return s;
}
const transition=(s,from,status,memberId=s.members[0].id)=>cmd(s,'phase',{memberId,from,status,level:'main',reason:'PRIVATE REASON'});
const mark=(s,value,eventId='before')=>cmd(s,'marks',{eventId,changes:[{memberId:s.members[0].id,before:s.marks[eventId]?.[s.members[0].id]||null,value}]});
test('Current pause/exit blocks marking old dates, removal and bulk, retaining historical attendance',()=>{
 for(const status of ['paused','left']){
  const s=transition(fixture(),today(),status),before=structuredClone(s);
  assert.equal(markable(s.members[0],s.events[0],today()),false);
  for(const value of [null,['present',false,null],['absent',false,null],['present',true,10]])assert.throws(()=>mark(s,value),/Верните его через «Состав»/);
  assert.throws(()=>cmd(s,'marks',{eventId:'pause',changes:s.members.slice().reverse().map(m=>({memberId:m.id,value:['present',false,null]}))}),/Верните/);
  assert.deepEqual(s,before);assert.equal(statistics(s,'2025-01-01','2025-12-31').present,1);
 }
});
test('Return opens active dates while dates during pause or after exit remain excluded',()=>{
 let s=transition(fixture(),'2025-02-01','paused');s=transition(s,'2025-03-01','active');
 assert.equal(markable(s.members[0],s.events[0],today()),true);
 assert.throws(()=>mark(s,['present',false,null],'pause'),/на эту дату/);
 s=mark(s,['present',false,null],'return');s=transition(s,'2025-04-01','left');s=transition(s,today(),'active');
 assert.throws(()=>mark(s,['absent',false,null],'left'),/на эту дату/);
 assert.equal(statistics(s,'2025-01-01',today()).present,2);
});
test('Future pause does not hide current members; future return does not activate them early',()=>{
 const future='2099-01-01';let s=transition(fixture(),future,'paused');assert.equal(markable(s.members[0],s.events[0],today()),true);
 s=transition(s,today(),'left');s=transition(s,future,'active');assert.equal(markable(s.members[0],s.events[0],today()),false);
});
test('All same-day transitions survive; latest determines eligibility; archive roundtrip retains history',()=>{
 let s=fixture();const day=today();for(const status of ['paused','active','left','active'])s=transition(s,day,status);
 assert.deepEqual(s.members[0].history.filter(h=>h.from===day).map(h=>h.status),['paused','active','left','active']);
 assert.equal(phase(s.members[0],day).status,'active');assert.equal(markable(s.members[0],s.events[0],day),true);
 assert.deepEqual(validateImport(JSON.parse(JSON.stringify({format:'choir-import-v1',members:s.members,events:s.events,marks:s.marks}))).members,s.members);
 const history=statistics(s,'2025-01-01',day).rows[0].membershipHistory;
 assert.deepEqual(history.slice(-4).map(h=>h.previousStatus),['active','paused','active','left']);
});
test('Report distinguishes pause/exit by date and shows wholly inactive rows without counting absences',()=>{
 let s=transition(fixture(),'2025-02-01','paused');s=transition(s,'2025-03-01','active');s=transition(s,'2025-04-01','left');
 const r=statistics(s,'2025-01-01','2025-04-30'),anna=r.rows[0];
 assert.deepEqual(anna.attendance.map(c=>c.membershipStatus||c.status),['left','unknown','paused','present']);
 assert.equal(anna.attendance[0].membershipFrom,'2025-04-01');assert.equal(anna.present,1);assert.equal(anna.absent,0);assert.equal(anna.percent,100);
 const paused=statistics(s,'2025-02-01','2025-02-28');assert.equal(paused.rows[0].id,s.members[0].id);assert.equal(paused.rows[0].percent,null);assert.equal(paused.events[0].total,1);
 assert.equal(statistics(s,'2025-04-20','2025-04-30').rows[0].membershipHistory.at(-1).status,'left');
});
test('Retroactive exclusion retains original mark in private cell and raw archive; no percent penalty',()=>{
 let s=transition(fixture(),'2025-01-10','paused');const r=statistics(s,'2025-01-01','2025-01-31');
 assert.equal(r.percent,null);assert.deepEqual(r.rows[0].attendance[0].recorded,['present',false,null]);assert.deepEqual(s.marks.before[s.members[0].id],['present',false,null]);
});
test('Public projections retain existing privacy: no status history, status dates, original excluded marks or reasons',()=>{
 let s=transition(fixture(),'2025-02-01','paused');s.share.names=true;
 for(const names of [true,false]){s.share.names=names;const r=publicReport(s,'2025-01-01','2025-12-31'),json=JSON.stringify(r);for(const key of ['membershipHistory','membershipStatus','membershipFrom','recorded','PRIVATE REASON',s.members[0].id])assert.equal(json.includes(key),false,key);assert.equal(r.stats.present,1);}
});
test('API rejects stale or direct requests and persists return/history atomically',async()=>{
 const db=new DatabaseSync(':memory:');try{
 for(const file of ['0000_graceful_wasp.sql','0001_song_dictionaries.sql','0002_singing_dictionaries.sql'])db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 const adapter=sqliteAdapter(db);let s=fixture();db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run('c','owner',JSON.stringify(s),today());
 async function call(type,payload){const row=db.prepare('SELECT * FROM choirs').get();const response=await handleApi(new Request('https://choir.test/api/choirs/c/command',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),revision:row.revision,type,payload})}),adapter,async()=>({userId:'owner'}));return {status:response.status,data:await response.json()};}
 assert.equal((await call('phase',{memberId:s.members[0].id,from:today(),status:'paused',level:'main'})).status,200);
 const before=db.prepare('SELECT * FROM choirs').get();
 const denied=await call('marks',{eventId:'before',changes:[{memberId:s.members[0].id,before:['present',false,null],value:['absent',false,null]}]});assert.equal(denied.status,400);assert.match(denied.data.error,/Верните/);assert.deepEqual(db.prepare('SELECT * FROM choirs').get(),before);
 assert.equal((await call('phase',{memberId:s.members[0].id,from:today(),status:'active',level:'main'})).status,200);
 assert.equal((await call('marks',{eventId:'before',changes:[{memberId:s.members[0].id,before:['present',false,null],value:['absent',false,null]}]})).status,200);
 s=JSON.parse(db.prepare('SELECT state FROM choirs').get().state);assert.deepEqual(s.members[0].history.slice(-2).map(h=>h.status),['paused','active']);
 }finally{db.close()}
});
