import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,calendar,statistics,eventDeletionSnapshot,validateImport} from '../lib/domain.mjs';
import {permissionsAt} from '../lib/permissions.mjs';
import {repertoireStatistics} from '../lib/repertoire-statistics.mjs';

const date='2026-01-04';
const cmd=(s,type,payload,owner=true)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'helper',owner);
const events=s=>calendar(s,date,date);
const deletion=(s,id)=>({eventId:id,before:eventDeletionSnapshot(s,events(s).find(e=>e.id===id))});
function fixture(){
 let s=cmd(initial('Хор'),'member',{name:'Анна',from:'2020-01-01'});
 for(const eventId of ['first','second'])s=cmd(s,'event',{eventId,date,time:'19:00'});
 return cmd(s,'marks',{eventId:'first',changes:[{memberId:s.members[0].id,value:['present',false,null]}]});
}
function repertoire(s){return cmd(s,'repertoireSave',{meeting:{id:'songs',eventId:'first',date,kind:'rehearsal',participation:'yes',items:[{id:'song',title:'Песня',rehearsedBy:'Дирижёр',conductedBy:''}]}})}

test('Deletion hides planned, held, cancelled and future meetings; only the exact event is removed',()=>{
 for(const status of ['planned','held','cancelled']){
  let s=fixture();s.events[0].status=status;
  const marks=structuredClone(s.marks);s=cmd(s,'eventDelete',deletion(s,'first'));
  assert.deepEqual(events(s).map(e=>e.id),['second']);assert.deepEqual(s.marks,marks);
  assert.equal(statistics(s,date,date).events.length,0);
  assert.throws(()=>cmd(s,'eventStatus',{eventId:'first',status:'planned'}),e=>e.status===409);
  assert.throws(()=>cmd(s,'marks',{eventId:'first',changes:[]}),e=>e.status===409);
 }
 let s=cmd(initial('Будущая'),'event',{eventId:'future',date:'2099-01-04',time:'19:00'});
 s=cmd(s,'eventDelete',{eventId:'future',before:eventDeletionSnapshot(s,calendar(s,'2099-01-04','2099-01-04')[0])});
 assert.deepEqual(calendar(s,'2099-01-04','2099-01-04'),[]);
});
test('A regular date stays deleted after repeated reads and archive roundtrip; later dates remain',()=>{
 let s=initial('Хор');s.schedules=[{from:date,weekday:0,time:'19:00'}];
 const id='regular:'+date;s=cmd(s,'eventDelete',deletion(s,id));
 for(let i=0;i<3;i++)assert.deepEqual(events(s),[]);
 const imported=validateImport({format:'choir-import-v1',members:s.members,events:s.events,marks:s.marks});
 assert.deepEqual(events({...s,...imported}),[]);
 assert.equal(calendar(s,'2026-01-11','2026-01-11')[0].id,'regular:2026-01-11');
});
test('Linked and legacy repertoire are deleted together, names retained, stale autosave rejected',()=>{
 for(const legacy of [false,true]){
  let s=repertoire(fixture());if(legacy)delete s.repertoire.meetings[0].eventId;
  const saved=structuredClone(s.repertoire.meetings[0]);s=cmd(s,'eventDelete',deletion(s,'first'));
  assert.equal(s.repertoire.meetings.length,0);assert.deepEqual(s.repertoire.titles,['Песня']);
  assert.deepEqual(events(s).map(e=>e.id),['second']);assert.equal(repertoireStatistics(s,'2026','2026-11-24').top.length,0);
  assert.throws(()=>cmd(s,'repertoireSave',{meeting:saved,beforeVersion:saved.version}),e=>e.status===409);
 }
 let s=initial('Только репертуар');s.repertoire={meetings:[{id:'legacy',date,kind:'service',items:[],participation:'yes'}],imports:[]};
 s=cmd(s,'eventDelete',deletion(s,'repertoire:legacy'));assert.deepEqual(events(s),[]);
});
test('Stale confirmation cannot delete newly changed attendance or repertoire; unrelated edits are allowed',()=>{
 for(const mutate of [s=>cmd(s,'eventStatus',{eventId:'first',status:'held'}),s=>cmd(s,'marks',{eventId:'first',changes:[{memberId:s.members[0].id,before:['present',false,null],value:['absent',false,null]}]}),repertoire]){
  const s=fixture(),p=deletion(s,'first'),changed=mutate(s);
  assert.throws(()=>cmd(changed,'eventDelete',p),e=>e.status===409);
 }
 let s=repertoire(fixture());const p=deletion(s,'first');
 s=cmd(s,'repertoireSave',{meeting:{...s.repertoire.meetings[0],notes:'Изменено'},beforeVersion:1});
 assert.throws(()=>cmd(s,'eventDelete',p),e=>e.status===409);
 s=fixture();const unchanged=deletion(s,'first');s=cmd(s,'eventStatus',{eventId:'second',status:'held'});
 assert.deepEqual(events(cmd(s,'eventDelete',unchanged)).map(e=>e.id),['second']);
});
test('Deletion requires attendance edit and linked repertoire edit, even if repertoire is hidden',()=>{
 for(const attendance of ['none','view','edit'])for(const rep of ['none','view','edit']){
  const s=repertoire(fixture());s.editorPermissions={helper:{...permissionsAt('none'),attendance,repertoire:rep}};
  if(attendance==='edit'&&rep==='edit')assert.equal(events(cmd(s,'eventDelete',deletion(s,'first'),false)).length,1);
  else assert.throws(()=>cmd(s,'eventDelete',deletion(s,'first'),false),e=>e.status===403);
 }
 const s=fixture();s.editorPermissions={helper:{...permissionsAt('none'),attendance:'edit'}};
 assert.equal(events(cmd(s,'eventDelete',deletion(s,'first'),false)).length,1);
});
test('Deletion is idempotent, requires confirmation snapshot and rejects unknown IDs',()=>{
 const s=fixture(),command={id:crypto.randomUUID(),type:'eventDelete',payload:deletion(s,'first')};
 const next=applyCommand(s,command,'owner');assert.deepEqual(applyCommand(next,command,'owner'),next);
 assert.throws(()=>cmd(s,'eventDelete',{eventId:'first'}),e=>e.status===409);
 assert.throws(()=>cmd(s,'eventDelete',{eventId:'missing'}),e=>e.status===404);
});
