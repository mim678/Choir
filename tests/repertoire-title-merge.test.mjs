import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mergeTitles,run,sha} from '../scripts/merge-repertoire-titles.mjs';
import {initial,applyCommand} from '../lib/domain.mjs';

test('Exact title merge keeps repeated performances and source, rebuilds suggestions and rejects stale editors',()=>{
 const s=initial('Choir');s.repertoire={imports:['sheet'],titles:['Old title','New title','Different work'],meetings:[{id:'m',date:'2026-01-01',kind:'service',participation:'yes',label:'',notes:'original note',version:4,source:{rows:[{cell:'A1',text:'Old title'}]},items:[{id:'i1',title:'Old title',rehearsedBy:'A',conductedBy:'B'},{id:'i2',title:'New title',rehearsedBy:'C',conductedBy:'D'}]},{id:'untouched',date:'2026-01-02',kind:'service',version:2,items:[{id:'other',title:'Different work'}]}]};
 const plan={format:'choir-title-merge-v1',request:'test',groups:[{canonical:'New title',variants:['Old title','New title'],reason:'Owner confirmation'}]};
 const {next,report}=mergeTitles(s,plan);
 assert.equal(report.renamed,1);assert.equal(report.performances,3);assert.equal(next.repertoire.meetings[0].version,5);
 assert.deepEqual(next.repertoire.titles,['Different work','New title']);
 assert.deepEqual(next.repertoire.meetings[0].source,s.repertoire.meetings[0].source);
 assert.deepEqual(next.repertoire.meetings[1],s.repertoire.meetings[1]);assert.deepEqual(next.marks,s.marks);
 assert.equal(s.repertoire.meetings[0].items[0].title,'Old title');
 assert.throws(()=>applyCommand(next,{id:'stale',type:'repertoireSave',payload:{meeting:s.repertoire.meetings[0],beforeVersion:4}},'editor'),/изменён/);
 assert.throws(()=>mergeTitles(s,{...plan,groups:[{...plan.groups[0],variants:['Unknown','New title']}]}),/Unknown source/);
 assert.throws(()=>mergeTitles(s,{...plan,groups:[...plan.groups,plan.groups[0]]}),/Overlapping/);
});

test('SQLite dry run, revision and SHA guards, backup, other choirs and replay protection',()=>{
 const dir=mkdtempSync(join(tmpdir(),'title-merge-'));
 try{
  const file=join(dir,'test.sqlite'),backup=join(dir,'before.sqlite'),db=new DatabaseSync(file);
  db.exec('CREATE TABLE choirs(id TEXT PRIMARY KEY,revision INTEGER,state TEXT)');
  const s=initial('Choir');s.repertoire={meetings:[{id:'m',date:'2026-01-02',kind:'service',version:1,items:[{id:'a',title:'Old title'},{id:'b',title:'New title'}]}],imports:[]};const original=JSON.stringify(s);
  db.prepare('INSERT INTO choirs VALUES(?,?,?)').run('target',7,original);db.prepare('INSERT INTO choirs VALUES(?,?,?)').run('other',2,original);
  const plan={format:'choir-title-merge-v1',choirId:'target',revision:7,stateSha256:sha(original),request:'test',groups:[{canonical:'New title',variants:['Old title','New title'],reason:'Owner confirmation'}]};
  assert.equal(run(file,plan).applied,false);assert.equal(db.prepare("SELECT state FROM choirs WHERE id='target'").get().state,original);
  assert.throws(()=>run(file,{...plan,revision:6},backup),/Stale revision/);assert(!existsSync(backup));
  assert.throws(()=>run(file,{...plan,stateSha256:'0'.repeat(64)},backup),/Stale state/);assert(!existsSync(backup));
  const report=run(file,plan,backup);assert.equal(report.revision,8);assert.equal(report.quickCheck,'ok');
  const b=new DatabaseSync(backup,{readOnly:true});assert.equal(b.prepare("SELECT state FROM choirs WHERE id='target'").get().state,original);b.close();
  assert.equal(db.prepare("SELECT state FROM choirs WHERE id='other'").get().state,original);
  assert.throws(()=>run(file,plan,join(dir,'replay.sqlite')),/Stale revision/);assert(!existsSync(join(dir,'replay.sqlite')));
  db.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
