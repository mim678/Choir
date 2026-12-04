import {applyCommand} from './domain.mjs';
import {captureEdit,editorSnapshotState,prepareEntry,withEntryDecisions} from './offline-merge.mjs';
export {changedMessage,foldConflict,prepareEntry,resolveEntry,withEntryDecisions} from './offline-merge.mjs';

// Each entry has its own storage key. Two tabs appending or acknowledging
// different commands cannot replace one another's work with a stale array.
export const outboxPrefix = user => 'choir:outbox:'+encodeURIComponent(user)+':';
const entryKey = (user,id) => outboxPrefix(user)+id;
export function readOutbox(storage,user){
 const legacyKey='choir:queue:'+user;
 const legacy=JSON.parse(storage.getItem(legacyKey)||'[]');
 const entries=new Map();
 let migrated=true;
 for(const [index,old] of legacy.entries()){
  const key=entryKey(user,old.command.id),item={...old,order:index,legacy:true};
  entries.set(old.command.id,item);
  // A full browser store might not have room for both formats. Keep the
  // original array readable until every unacknowledged entry is durable.
  if(!storage.getItem(key)){
   try{storage.setItem(key,JSON.stringify(item))}catch{migrated=false}
  }
 }
 if(legacy.length&&migrated)storage.removeItem(legacyKey);
 const prefix=outboxPrefix(user);
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);
  if(key?.startsWith(prefix)){
   const raw=storage.getItem(key);
   if(raw){const item=JSON.parse(raw);entries.set(item.command.id,item);}
  }
 }
 for(const parent of entries.values())for(const step of parent.followingDecisions||[]){
  const child=entries.get(step.id);
  if(child)entries.set(step.id,withEntryDecisions(child,step.decisions));
 }
 return [...entries.values()].sort((a,b)=>a.order-b.order||a.command.id.localeCompare(b.command.id));
}
export function storeEntry(storage,user,item){storage.setItem(entryKey(user,item.command.id),JSON.stringify(item));}
export function removeEntry(storage,user,id){
 // Carry the single durable answer forward before acknowledging its head.
 // If a write fails or the app closes, the head still contains the entire plan.
 const current=JSON.parse(storage.getItem(entryKey(user,id))||'null');
 for(const step of current?.followingDecisions||[]){
  const raw=storage.getItem(entryKey(user,step.id));
  if(raw)storeEntry(storage,user,withEntryDecisions(JSON.parse(raw),step.decisions));
 }
 const legacyKey='choir:queue:'+user;
 const raw=storage.getItem(legacyKey);
 if(raw){
  const legacy=JSON.parse(raw),rest=legacy.filter(q=>q.command.id!==id);
  if(!rest.length)storage.removeItem(legacyKey);
  else if(rest.length!==legacy.length)storage.setItem(legacyKey,JSON.stringify(rest));
 }
 storage.removeItem(entryKey(user,id));
}
export const offlineTypes=new Set(['member','memberEdit','memberDelete','phase','event','eventStatus','eventDelete','marks','schedule','settings','conductorAdd','conductorEdit','conductorDelete','repertoireSave','repertoireDelete','repertoireTitleRename','singingSave','singingDelete','singingPersonAdd','singingPersonRemove']);
export function createEntry(doc,command,pending,user){
 const now=Date.now();
 if(command.type==='member')command={...command,payload:{...command.payload,memberId:command.id}};
 if(command.type==='event'&&!command.payload.eventId)command={...command,payload:{...command.payload,eventId:command.id}};
 if(command.type==='phase')command={...command,payload:{...command.payload,recordedAt:new Date(now).toISOString()}};
 // Validate before writing or showing success, including all domain limits.
 let state=doc.state;
 if(['repertoireSave','singingSave'].includes(command.type)&&Object.hasOwn(command.payload,'_editorBase')){
  const {_editorBase,...payload}=command.payload;
  command={...command,payload};
  state=editorSnapshotState(state,command,_editorBase);
 }
 const next=applyCommand(state,command,user,true,doc.id);
 return {choirId:doc.id,command,edit:captureEdit(state,next,command),order:Math.max(now,(pending.at(-1)?.order??0)+1),expectedRevision:doc.localRevision??doc.revision,
  after:doc.lastPendingId||null};
}
export function restoreLegacyBase(doc,queue){
 if(doc.offlineBase||!doc.owner)return doc;
 const pending=queue.filter(q=>q.legacy&&q.choirId===doc.id&&q.command.type==='marks');
 if(!pending.length)return {...doc,offlineBase:true};
 const state=structuredClone(doc.state);
 for(const {command} of pending.reverse()){
  const {eventId,changes}=command.payload,row=state.marks[eventId];
  if(row)for(const {memberId,before} of changes){if(before)row[memberId]=before;else delete row[memberId];}
  state.applied=state.applied.filter(id=>id!==command.id);
 }
 return {...doc,state,offlineBase:true};
}
export function projectOutbox(base,queue,user){
 if(!base.owner)return base;
 let doc={...base,localRevision:base.revision,lastPendingId:null,blocked:false};
 for(const item of queue){
  if(item.choirId!==base.id||doc.state.applied.includes(item.command.id))continue;
  try{
   if(item.conflict)break;
   if(item.unavailable)continue;
   const {command,next}=prepareEntry(item,{...doc,revision:doc.localRevision},user);
   if(command)doc={...doc,state:next,localRevision:doc.localRevision+1,lastPendingId:item.command.id};
  }catch{return {...doc,blocked:true}}
 }
 if(queue.some(item=>item.choirId===base.id&&(item.conflict||item.unavailable)&&!base.state.applied.includes(item.command.id)))doc.blocked=true;
 return doc;
}
