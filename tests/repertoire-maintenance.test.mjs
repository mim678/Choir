import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {initial} from '../lib/domain.mjs';

test('Maintenance import guards stale plans, preserves other choirs and creates a restorable backup',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const dir=mkdtempSync(join(tmpdir(),'repertoire-import-'));
 try{
  const file=join(dir,'test.sqlite'),bundle=join(dir,'bundle.json'),backup=join(dir,'backup.sqlite');
  const db=new DatabaseSync(file);db.exec('CREATE TABLE choirs(id TEXT PRIMARY KEY,owner TEXT,state TEXT,revision INTEGER)');
  const original=JSON.stringify(initial('Хор'));db.prepare('INSERT INTO choirs VALUES(?,?,?,?)').run('target','owner',original,5);db.prepare('INSERT INTO choirs VALUES(?,?,?,?)').run('other','other',original,8);
  writeFileSync(bundle,JSON.stringify({format:'choir-repertoire-v1',sourceId:'sheet',meetings:[{id:'imported',date:'2026-02-01',kind:'service',label:'',participation:'unknown',notes:'',items:[]}]}));
  const run=(...args)=>spawnSync(process.execPath,[resolve('scripts/apply-repertoire-import.mjs'),file,'target',bundle,...args],{encoding:'utf8'});
  const preview=run();assert.equal(preview.status,0,preview.stderr);const plan=JSON.parse(preview.stdout);assert.equal(plan.applied,false);assert.equal(plan.revision,5);
  const stale=run('--apply','4',plan.sha,backup);assert.notEqual(stale.status,0);assert.equal(existsSync(backup),false);assert.equal(db.prepare("SELECT revision FROM choirs WHERE id='target'").get().revision,5);
  const result=run('--apply','5',plan.sha,backup);assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);assert.equal(report.meetings,1);assert.equal(report.revision,6);
  const snapshot=new DatabaseSync(backup,{readOnly:true});assert.equal(snapshot.prepare("SELECT state FROM choirs WHERE id='target'").get().state,original);snapshot.close();
  assert.equal(db.prepare("SELECT state FROM choirs WHERE id='other'").get().state,original);
  const current=db.prepare("SELECT state FROM choirs WHERE id='target'").get().state;
  assert.equal(JSON.parse(current).events.length,0);assert.equal(JSON.parse(current).repertoire.meetings[0].id,'imported');
  const replay=run();assert.notEqual(replay.status,0);assert.equal(db.prepare("SELECT state FROM choirs WHERE id='target'").get().state,current);
  db.close();
 }finally{rmSync(dir,{recursive:true,force:true})}
});
