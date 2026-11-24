// Verify a real snapshot in disposable SQLite; the source database is never opened.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {statistics,phase} from '../lib/domain.mjs';
import {planMembershipHistory} from '../lib/membership-history.mjs';
const [snapshotPath,planPath]=process.argv.slice(2);
if(!snapshotPath||!planPath)throw Error('Укажите snapshot.json и plan.json');
const original=JSON.parse(readFileSync(snapshotPath))[0],before=JSON.parse(original.state),plan=JSON.parse(readFileSync(planPath));
const dir=mkdtempSync('/tmp/choir-reconcile-'),file=dir+'/test.sqlite',db=new DatabaseSync(file);
db.exec('CREATE TABLE choirs(id TEXT PRIMARY KEY,state TEXT,revision INTEGER)');db.prepare('INSERT INTO choirs VALUES(?,?,?)').run(original.id,original.state,original.revision);
const apply=()=>spawnSync(process.execPath,['scripts/reconcile-membership.mjs','apply',planPath,file],{encoding:'utf8'});
try{
 const result=apply();assert.equal(result.status,0,result.stderr);
 const row=db.prepare('SELECT * FROM choirs').get(),after=JSON.parse(row.state);
 assert.equal(row.revision,original.revision+1);assert.deepEqual(after.events,before.events);assert.deepEqual(after.marks,before.marks);
 for(const key of Object.keys(before).filter(k=>!['members','audit'].includes(k)))assert.deepEqual(after[key],before[key],key);
 for(let i=0;i<before.members.length;i++){
  const a=before.members[i],b=after.members[i];for(const key of Object.keys(a).filter(k=>k!=='history'))assert.deepEqual(b[key],a[key]);
  for(const h of a.history)assert.ok(b.history.some(x=>JSON.stringify(x)===JSON.stringify(h)),'manual history preserved');
 }
 const a=statistics(before,'2022-01-01','2026-11-21'),b=statistics(after,'2022-01-01','2026-11-21');
 for(const key of ['present','absent','excused','percent','held','cancelled','late','minutes'])assert.equal(a[key],b[key],key);
 for(let i=0;i<a.events.length;i++)for(const key of ['present','absent','excused','total','percent'])assert.equal(a.events[i][key],b.events[i][key]);
 for(const old of a.rows){const current=b.rows.find(r=>r.id===old.id);assert.ok(current);assert.equal(current.percent,old.percent);}
 assert.equal(planMembershipHistory(after,plan.rule).changes.length,0);
 const again=apply();assert.notEqual(again.status,0);assert.match(again.stderr,/Данные изменились после анализа/);assert.equal(db.prepare('SELECT state FROM choirs').get().state,row.state);
 console.log(JSON.stringify({passed:true,revision:row.revision,marks:Object.values(after.marks).reduce((n,m)=>n+Object.keys(m).length,0),present:b.present,absent:b.absent,unknownBefore:a.unknown,unknownAfter:b.unknown,newPauses:plan.changes.filter(m=>m.currentBefore==='active'&&m.currentAfter==='paused').length,manualHistoryPreserved:true,allDateAndPersonPercentagesPreserved:true,stalePlanRejected:true,idempotentAnalysis:true}));
}finally{db.close();rmSync(dir,{recursive:true});}
