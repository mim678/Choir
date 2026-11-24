// Exact, reviewed title mappings only. No fuzzy matching or deletion of performances.
// node scripts/merge-repertoire-titles.mjs DB PLAN [--apply NEW_BACKUP.sqlite]
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {songTitles} from '../lib/repertoire.mjs';

export const sha=value=>createHash('sha256').update(value).digest('hex');
export function mergeTitles(state,plan){
 assert.equal(plan.format,'choir-title-merge-v1');
 assert.equal(typeof plan.request,'string');assert(plan.request.length>0);
 assert(Array.isArray(plan.groups)&&plan.groups.length>0);
 const originals=new Set([...(state.repertoire.titles||[]),...state.repertoire.meetings.flatMap(m=>m.items.map(i=>i.title))]);
 const replacements=new Map();
 for(const group of plan.groups){
  assert(typeof group.canonical==='string'&&group.canonical.trim()===group.canonical&&group.canonical.length>0&&group.canonical.length<=500);
  assert(Array.isArray(group.variants)&&group.variants.length>=2);
  assert(typeof group.reason==='string'&&group.reason.length>0);
  for(const from of group.variants){assert(originals.has(from),'Unknown source title');assert(!replacements.has(from),'Overlapping groups');replacements.set(from,group.canonical);}
 }
 for(const target of replacements.values())assert(!replacements.has(target)||replacements.get(target)===target,'Chained mappings are forbidden');
 const next=structuredClone(state);let renamed=0,changedMeetings=0;
 for(const meeting of next.repertoire.meetings){
  let changed=false;
  for(const item of meeting.items){const title=replacements.get(item.title)??item.title;if(title!==item.title){item.title=title;renamed++;changed=true;}}
  if(changed){assert(Number.isSafeInteger(meeting.version)&&meeting.version>=1);meeting.version++;changedMeetings++;}
 }
 assert(renamed>0,'No performance titles to change');
 next.repertoire.titles=songTitles({...next.repertoire,titles:(state.repertoire.titles||[]).map(t=>replacements.get(t)??t)});
 // Restore the only allowed changes and compare the entire document. This also
 // proves dates, item IDs/order, source cells, conductors and attendance survive.
 const restored=structuredClone(next);
 for(let n=0;n<state.repertoire.meetings.length;n++){
  const old=state.repertoire.meetings[n],current=restored.repertoire.meetings[n];current.version=old.version;
  for(let k=0;k<old.items.length;k++)current.items[k].title=old.items[k].title;
 }
 if(Object.hasOwn(state.repertoire,'titles'))restored.repertoire.titles=state.repertoire.titles;else delete restored.repertoire.titles;
 assert.deepEqual(restored,state);
 const report={groups:plan.groups.length,titlesBefore:originals.size,titlesAfter:new Set(next.repertoire.meetings.flatMap(m=>m.items.map(i=>i.title)).concat(next.repertoire.titles)).size,renamed,changedMeetings,meetings:next.repertoire.meetings.length,performances:next.repertoire.meetings.reduce((n,m)=>n+m.items.length,0)};
 next.audit=[...(state.audit||[]),{at:new Date().toISOString(),actor:plan.request,type:'repertoireTitlesMerge',mappingSha256:sha(JSON.stringify(plan.groups)),...report}];
 assert(Buffer.byteLength(JSON.stringify(next))<=1700000,'Archive size limit exceeded');
 return {next,report};
}

export function run(file,plan,backup){
 process.umask(0o077);
 assert(existsSync(file),'Database must already exist');
 const db=new DatabaseSync(file,{readOnly:!backup});db.exec('PRAGMA busy_timeout=5000');
 try{
  const read=()=>{const row=db.prepare('SELECT id,revision,state FROM choirs WHERE id=?').get(plan.choirId);assert(row,'Choir not found');assert.equal(row.revision,plan.revision,'Stale revision');assert.equal(sha(row.state),plan.stateSha256,'Stale state');return row;};
  const before=read(),preview=mergeTitles(JSON.parse(before.state),plan);
  if(!backup)return {applied:false,revision:before.revision,...preview.report};
  assert(backup.endsWith('.sqlite')&&!existsSync(backup),'Backup path must be new');
  db.prepare('VACUUM INTO ?').run(backup);
  db.exec('BEGIN IMMEDIATE');
  try{
   const row=read();
   const result=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').run(JSON.stringify(preview.next),row.id,row.revision);
   assert.equal(result.changes,1);db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  const after=db.prepare('SELECT revision,state FROM choirs WHERE id=?').get(plan.choirId);
  assert.equal(after.revision,before.revision+1);assert.deepEqual(JSON.parse(after.state),preview.next);
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
  return {applied:true,revision:after.revision,backup,...preview.report,quickCheck:'ok'};
 }finally{db.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,planFile,mode,backup,...extra]=process.argv.slice(2);
 assert(file&&planFile&&!extra.length&&(!mode&&!backup||mode==='--apply'&&backup),'Expected DB PLAN [--apply BACKUP.sqlite]');
 console.log(JSON.stringify(run(file,JSON.parse(readFileSync(planFile,'utf8')),backup)));
}
