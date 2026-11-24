import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {initial,statistics,phase} from '../lib/domain.mjs';
import {planDepartureHistory} from '../lib/departure-history.mjs';
const rule={asOf:'2026-11-22',markedFrom:'2026-11-21'};
const h=(from,status,extra={})=>({from,status,level:'main',scope:'all',reason:'',...extra});
function fixture(){
 const s=initial('Хор');
 s.members=[{id:'a',name:'Выбыл',history:[h('2026-01-01','active'),h('2026-11-21','left')]},{id:'b',name:'В составе',history:[h('2026-01-01','active')]}];
 s.events=Array.from({length:20},(_,i)=>({id:'e'+i,date:new Date(Date.UTC(2026,0,1+i*7)).toISOString().slice(0,10),time:'19:00',kind:'rehearsal',source:'import',status:'held'}));
 s.marks=Object.fromEntries(s.events.map((e,i)=>[e.id,{a:[i===0?'present':'absent',false,null],b:['present',false,null]}]));return s;
}
test('Confirmed exit begins at first missed rehearsal; presence and raw marks survive, later absences excluded',()=>{
 const s=fixture(),original=structuredClone(s),p=planDepartureHistory(s,rule);assert.equal(p.changes.length,1);assert.deepEqual(s,original);
 const c=p.changes[0];assert.equal(c.from,'2026-01-08');s.members[0].history=c.after;
 const report=statistics(s,'2026-01-01',rule.asOf),before=statistics(original,'2026-01-01',rule.asOf);
 assert.equal(report.present,before.present);assert.equal(report.absent,0);assert.equal(before.absent,19);assert.equal(report.rows.find(r=>r.id==='a').percent,100);
 assert.equal(phase(s.members[0],'2026-01-01').status,'active');assert.equal(phase(s.members[0],'2026-01-08').status,'left');assert.deepEqual(s.marks,original.marks);
 assert.equal(planDepartureHistory(s,rule).changes.length,0);
});
test('Only recent owner exits: active/paused, older exits, missing/recent presence are untouched',()=>{
 for(const change of [m=>m.history.pop(),m=>m.history.at(-1).status='paused',m=>m.history.at(-1).from='2026-11-20']){
  const s=fixture();change(s.members[0]);assert.equal(planDepartureHistory(s,rule).changes.length,0);
 }
 const missing=fixture();missing.marks.e0.a[0]='absent';assert.equal(planDepartureHistory(missing,rule).changes.length,0);
 const recent=fixture();recent.events.push({...recent.events[0],id:'recent',date:'2026-11-20'});recent.marks.recent={a:['present',false,null]};assert.equal(planDepartureHistory(recent,rule).changes.length,0);
});
test('Final inferred pauses and false returns replaced; earlier history and current level preserved',()=>{
 const s=fixture(),m=s.members[0];m.history.splice(1,0,h('2026-02-01','paused',{inferred:true}),h('2026-03-01','active',{inferred:true}));m.history.push(h('2026-11-22','left',{level:'trial',recordedAt:'2026-11-22T12:00:00Z'}));
 const c=planDepartureHistory(s,rule).changes[0];assert.equal(c.after.length,2);assert.equal(c.after[1].level,'trial');assert.equal(c.after[1].recordedAt,'2026-11-22T12:00:00Z');assert.deepEqual(c.before,m.history);
 m.history.splice(1,0,h('2026-02-01','active'));assert.equal(planDepartureHistory(s,rule).changes.length,0);
});
test('All types of presence and same-day presence bound exit; cancelled/deleted meetings and empty dates do not',()=>{
 const s=fixture();s.events.push({...s.events[5],id:'concert',kind:'concert'});s.marks.concert={a:['present',false,null]};
 s.events[6].status='cancelled';s.events[7].deleted=true;s.marks.e8={};
 const c=planDepartureHistory(s,rule).changes[0];assert.equal(c.lastPresent,s.events[5].date);assert.equal(c.from,s.events[9].date);
});
test('Few meetings or duplicate same-day events do not establish long absence',()=>{
 const s=fixture();s.events=s.events.slice(0,4);for(let i=0;i<20;i++){s.events.push({...s.events[3],id:'duplicate'+i});s.marks['duplicate'+i]={b:['present',false,null]};}
 assert.equal(planDepartureHistory(s,rule).changes.length,0);
});
test('SQLite apply records original history, preserves unrelated state and rejects stale or tampered plans',()=>{
 const dir=mkdtempSync('/tmp/departures-'),file=dir+'/db.sqlite',planFile=dir+'/plan.json',db=new DatabaseSync(file),state=fixture();
 try{
  db.exec('CREATE TABLE choirs(id TEXT PRIMARY KEY,state TEXT,revision INTEGER)');const encoded=JSON.stringify(state);db.prepare('INSERT INTO choirs VALUES(?,?,?)').run('choir',encoded,4);
  const p={choirId:'choir',revision:4,stateHash:createHash('sha256').update(encoded).digest('hex'),...planDepartureHistory(state,rule)};
  const run=()=>spawnSync(process.execPath,['scripts/reconcile-departures.mjs','apply',planFile,file],{encoding:'utf8'});
  const corrupt=structuredClone(p);corrupt.changes[0].after[1].from='2026-01-01';writeFileSync(planFile,JSON.stringify(corrupt));assert.notEqual(run().status,0);assert.equal(db.prepare('SELECT state FROM choirs').get().state,encoded);
  writeFileSync(planFile,JSON.stringify(p));const result=run();assert.equal(result.status,0,result.stderr);
  const row=db.prepare('SELECT * FROM choirs').get(),after=JSON.parse(row.state);assert.equal(row.revision,5);
  for(const key of Object.keys(state).filter(k=>!['members','audit'].includes(k)))assert.deepEqual(after[key],state[key]);assert.deepEqual(after.members[1],state.members[1]);assert.deepEqual(after.audit.at(-1).changes[0].before,state.members[0].history);
  const again=run();assert.notEqual(again.status,0);assert.match(again.stderr,/Данные изменились/);assert.equal(db.prepare('SELECT state FROM choirs').get().state,row.state);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
