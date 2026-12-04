import {applyCommand,calendar,DomainError,eventDeletionSnapshot,memberDeletionSnapshot,expected,phase,scheduleDays,today} from './domain.mjs';
import {collectiveType} from './collective-type.mjs';
import {songIdentity,titleKey} from './repertoire.mjs';
import {conductorNames} from './repertoire-statistics.mjs';
import {singingKey,singingServiceId} from './common-singing.mjs';

export const changedMessage='Данные изменились на другом устройстве.';
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const equal=(a,b)=>{
 if(a===b)return true;
 if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
 if(!plain(a)||!plain(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));
};
const withoutVersion = row=>{
 if(!row)return null;
 const {version,source,eventReason,eventStatus,...editable}=row;
 return editable;
};
function eventAt(state,id,dateHint){
 const date=state.events.find(e=>e.id===id)?.date||dateHint||(id?.startsWith('regular:')?id.slice(8):state.repertoire?.meetings.find(m=>m.eventId===id||'repertoire:'+m.id===id)?.date);
 return date?calendar(state,date,date).find(e=>e.id===id):null;
}
const meetingAt=(s,p)=>s.repertoire?.meetings?.find(m=>m.id===(p.meetingId||p.meeting?.id));
const serviceAt=(s,p)=>s.singing?.days?.find(d=>singingServiceId(d)===(p.serviceId||singingServiceId(p.day)));
const memberAt=(s,p)=>s.members.find(m=>m.id===p.memberId);

// A long-lived form carries the record it originally displayed. Other records
// still use the current document for permission, linkage and validation.
export function editorSnapshotState(state,command,base){
 const p=command.payload,meeting=command.type==='repertoireSave';
 const current=meeting?meetingAt(state,p):serviceAt(state,p);
 if((current?.version??null)===(p.beforeVersion??null)&&equal(withoutVersion(current),withoutVersion(base)))return state;
 const collection=meeting?'repertoire':'singing',key=meeting?'meetings':'days';
 const id=meeting?p.meeting.id:singingServiceId(p.day),identity=meeting?r=>r.id:singingServiceId;
 if(base!==null&&(identity(base)!==id||(base.version??null)!==(p.beforeVersion??null)))return state;
 let events=state.events;
 if(meeting&&base?.eventId&&!eventAt(state,base.eventId,base.date)){
  // Restore the form's former event only in this validation snapshot. The
  // actual server command is always checked separately against its live event.
  events=[...events.filter(e=>e.id!==base.eventId),{id:base.eventId,date:base.date,time:base.time||'19:00',
   kind:base.kind,title:base.label||'Спевка',status:'planned',reason:'',source:'extra'}];
 }
 const list=(state[collection]?.[key]||[]).filter(row=>identity(row)!==id);
 if(base)list.push(base);
 return {...state,events,[collection]:{...state[collection],[key]:list}};
}

// Store only the part of the document that the original command can change.
function subject(s,command,scope){
 const {type,payload:p}=command;
 switch(type){
 case 'settings':return {name:s.name,lateEnabled:s.lateEnabled,timezone:s.timezone,collectiveType:collectiveType(s)};
 case 'memberEdit':{
  const m=memberAt(s,p);
  return m?{name:m.name,voice:m.voice||'',phone:m.phone||'',birthday:m.birthday||''}:null;
 }
 case 'member':return memberAt(s,p)||null;
 case 'memberDelete':{
  const m=memberAt(s,p);
  return m?JSON.parse(memberDeletionSnapshot(s,m)):null;
 }
 case 'phase':{
  const m=memberAt(s,p);
  const h=m?.history.filter(h=>h.from===p.from).at(-1);
  return h?{from:h.from,status:h.status,level:h.level,scope:h.scope,reason:h.reason||''}:null;
 }
 case 'marks':return Object.fromEntries(p.changes.map(c=>[c.memberId,s.marks[p.eventId]?.[c.memberId]||null]));
 case 'event':return s.events.find(e=>e.id===p.eventId)||null;
 case 'eventStatus':{
  const e=eventAt(s,p.eventId);
  return e?{status:e.status,reason:e.reason||''}:null;
 }
 case 'eventDelete':{
  const e=eventAt(s,p.eventId);
  return e?JSON.parse(eventDeletionSnapshot(s,e)):null;
 }
 case 'schedule':return s.schedules.filter(row=>row.from>=p.from);
 case 'repertoireSave':return withoutVersion(meetingAt(s,p));
 case 'repertoireDelete':{
  const meeting=meetingAt(s,p),e=meeting?calendar(s,meeting.date,meeting.date).find(e=>e.repertoireId===meeting.id):p.eventId&&eventAt(s,p.eventId,p.date);
  return meeting||e?{meeting:withoutVersion(meeting),event:e?JSON.parse(eventDeletionSnapshot(s,e)):null}:null;
 }
 case 'singingSave':case 'singingDelete':{
  const day=serviceAt(s,p);
  return withoutVersion(day?.deleted?null:day);
 }
 case 'singingPersonAdd':case 'singingPersonRemove':
  return s.singing?.[p.role]?.find(n=>singingKey(n)===singingKey(p.name))||null;
 case 'conductorDelete':case 'conductorEdit':case 'conductorAdd':{
  const names=conductorNames(s),lookup=n=>n?names.find(x=>titleKey(x)===titleKey(n))||null:null;
  return {before:lookup(p.before),name:lookup(p.name)};
 }
 case 'repertoireTitleRename':{
  const matches=new Set([songIdentity(p.before),songIdentity(p.title)]);
  const rows=[];
  for(const meeting of s.repertoire?.meetings||[])for(const piece of meeting.items){
   const key=JSON.stringify([meeting.id,piece.id]);
   if(scope?Object.hasOwn(scope,key):matches.has(songIdentity(piece.title)))rows.push([key,piece.title]);
  }
  return Object.fromEntries(rows);
 }
 default:throw new Error('Unsupported offline command');
 }
}

function markConditions(s,p){
 const event=eventAt(s,p.eventId),asOf=today(s.timezone),members=new Map(s.members.map(m=>[m.id,m]));
 return Object.fromEntries(p.changes.map(({memberId})=>{
  const member=members.get(memberId);
  return [memberId,{meeting:event?event.status==='cancelled'?'cancelled':'available':'deleted',
   member:member?phase(member,asOf)?.status||'inactive':'deleted',eligible:!!event&&!!member&&expected(member,event),lateEnabled:s.lateEnabled}];
 }));
}
export function captureEdit(state,next,command){
 const before=subject(state,command);
 const edit={before,local:subject(next,command,before)};
 if(command.type==='marks')edit.conditions=markConditions(state,command.payload);
 return edit;
}

/** @returns {never} */
function report(doc,changes,extra={}){
 const e=new DomainError(changedMessage,409);
 e.conflict={revision:doc.revision,changes,...extra};
 throw e;
}
const fieldNames={settings:'settings',member:'member',memberEdit:'member',memberDelete:'member',event:'event',eventStatus:'event',eventDelete:'event',phase:'phase',schedule:'schedule',marks:'marks',repertoireSave:'meeting',repertoireDelete:'meeting',singingSave:'service',singingDelete:'service',singingPersonAdd:'person',singingPersonRemove:'person',conductorEdit:'conductor',conductorAdd:'conductor',conductorDelete:'conductor',repertoireTitleRename:'titles'};

// Stable row IDs keep additions/removals/edits on different pieces independent.
function mergeRows(base,local,server,path,choose,uncertain){
 const ids=rows=>rows.map(r=>r.id),map=rows=>new Map(rows.map(r=>[r.id,r]));
 const [bm,lm,sm]=[base,local,server].map(map);
 const rows=new Map();
 for(const id of new Set([...sm.keys(),...lm.keys(),...bm.keys()])){
  const merged=merge(bm.get(id),lm.get(id),sm.get(id),path+'.'+id,choose,uncertain);
  if(merged!==undefined)rows.set(id,merged);
 }
 const common=rows=>rows.map(r=>r.id).filter(id=>bm.has(id)&&lm.has(id)&&sm.has(id));
 const [bo,lo,so]=[base,local,server].map(common);
 const order=merge(bo,lo,so,path+'.order',choose,uncertain);
 const result=[...order].filter(id=>rows.has(id));
 // Insert new/surviving rows beside their nearest predecessor in each source.
 for(const source of [ids(server),ids(local)]){
  let anchor=null;
  for(const id of source){
   if(!rows.has(id))continue;
   if(!result.includes(id))result.splice(anchor===null?0:result.indexOf(anchor)+1,0,id);
   anchor=id;
  }
 }
 return result.map(id=>rows.get(id));
}
function merge(base,local,server,field,choose,uncertain=false){
 if(equal(local,base)||equal(local,server))return server;
 if(!uncertain&&equal(server,base))return local;
 if(field.endsWith('.items')&&[base,local,server].every(v=>Array.isArray(v)&&v.every(r=>typeof r?.id==='string')))
  return mergeRows(base,local,server,field,choose,uncertain);
 if(plain(base)&&plain(local)&&plain(server)){
  const result={};
  for(const key of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(server)])){
   const value=merge(Object.hasOwn(base,key)?base[key]:undefined,Object.hasOwn(local,key)?local[key]:undefined,Object.hasOwn(server,key)?server[key]:undefined,field+'.'+key,choose,uncertain);
   if(value!==undefined)Object.defineProperty(result,key,{value,enumerable:true,configurable:true,writable:true});
  }
  return result;
 }
 return choose(field,local,server);
}
function decider(item,changes){
 return (field,local,server)=>{
  const change={field,local:local??null,server:server??null};
  const known=item.decisions?.find(d=>d.field===field&&equal(d.server,change.server)&&equal(d.local,change.local));
  if(known)return known.choice==='local'?local:server;
  changes.push(change);
  return server;
 };
}

export function withEntryDecisions(item,decisions){
 if(!decisions?.length)return item;
 const fields=new Set(decisions.map(d=>d.field));
 return {...item,decisions:[...(item.decisions||[]).filter(d=>!fields.has(d.field)),...decisions]};
}
export function resolveEntry(item,choice){
 if(!item.conflict||!['local','server'].includes(choice)||choice==='local'&&item.conflict.localUnavailable)throw new Error('Недоступная версия');
 const {conflict,error,unavailable,...rest}=item;
 const plan=conflict.plans?.[choice];
 if(plan){
  const first=plan.find(step=>step.id===item.command.id);
  return {...withEntryDecisions(rest,first?.decisions),followingDecisions:plan.filter(step=>step!==first)};
 }
 return withEntryDecisions(rest,conflict.changes.map(c=>({...c,choice})));
}

function chainTarget(command){
 const {type,payload:p}=command;
 switch(type){
 case 'settings':return type;
 case 'memberEdit':return JSON.stringify([type,p.memberId]);
 case 'repertoireSave':return JSON.stringify([type,p.meeting.id]);
 case 'singingSave':return JSON.stringify([type,singingServiceId(p.day)]);
 case 'marks':return JSON.stringify([type,p.eventId,p.changes.map(c=>c.memberId).sort()]);
 default:return null;
 }
}
function fieldValues(value,path,values=new Map()){
 values.set(path,value??null);
 if(plain(value))for(const [key,child] of Object.entries(value))fieldValues(child,path+'.'+key,values);
 if(path.endsWith('.items')&&Array.isArray(value)){
  values.set(path+'.order',value.map(row=>row.id));
  for(const row of value)fieldValues(row,path+'.'+row.id,values);
 }
 return values;
}
function chainPlan(entries,doc,user,target){
 const values=fieldValues(target,fieldNames[entries[0].command.type]),steps=[];
 for(const item of entries){
  let prepared;
  try{prepared=prepareEntry(item,doc,user);}
  catch(e){
   if(!e.conflict||e.conflict.localUnavailable)return null;
   // Ignore an intermediate conflicting value. Apply the decision at the
   // edit which actually introduces the final value the person selected.
   const decisions=e.conflict.changes.map(c=>({...c,choice:equal(c.local,values.get(c.field)??null)?'local':'server'}));
   steps.push({id:item.command.id,decisions});
   prepared=prepareEntry(withEntryDecisions(item,decisions),doc,user);
  }
  if(prepared.next)doc={...doc,state:prepared.next,revision:doc.revision+1};
 }
 return equal(subject(doc.state,entries[0].command),target)?steps:null;
}
// Several autosaves may describe one edit. Keep the physical commands and
// their delivery IDs intact. Fold the question only when BOTH answers can
// replay the complete chain and produce the exact selected merged document.
export function foldConflict(item,conflict,doc,queue,user){
 const target=chainTarget(item.command);
 if(!doc||!conflict||conflict.localUnavailable||!target||!item.edit||item.attemptedRevision!==undefined||item.decisions?.length)return conflict;
 const pending=queue.filter(q=>q.choirId===item.choirId);
 const start=pending.findIndex(q=>q.command.id===item.command.id);
 if(start<0)return conflict;
 const entries=[item];
 for(const next of pending.slice(start+1)){
  if(!next.edit||next.conflict||next.unavailable||next.decisions?.length||next.attemptedRevision!==undefined||
     chainTarget(next.command)!==target||!equal(entries.at(-1).edit.local,next.edit.before)||
     !equal(entries.at(-1).edit.conditions,next.edit.conditions))break;
  entries.push(next);
 }
 if(entries.length<2)return conflict;
 const last=entries.at(-1),aggregate={...item,command:{...last.command,id:item.command.id},edit:{...item.edit,local:last.edit.local}};
 try{
  let combined;
  try{prepareEntry(aggregate,doc,user);}
  catch(e){if(!e.conflict||e.conflict.localUnavailable)return conflict;combined=e.conflict;}
  const plans={};
  for(const choice of ['local','server']){
   const resolved=combined?resolveEntry({...aggregate,conflict:combined},choice):aggregate;
   const final=prepareEntry(resolved,doc,user),value=subject(final.next||doc.state,aggregate.command);
   plans[choice]=chainPlan(entries,doc,user,value);
   if(!plans[choice])return conflict;
  }
  return {...(combined||{revision:doc.revision,changes:[],automatic:true}),plans};
 }catch{return conflict;}
}

function schedulePayload(p,state){
 const now=today(state.timezone);
 if(p.from>=now)return p;
 // Moving the start forward is equivalent only if no intervening rule would
 // be removed and the elapsed days had exactly the same rehearsal times.
 // With a single rule in force, one week covers every possible weekday.
 if(state.schedules.some(rule=>rule.from>=p.from&&rule.from<now))return p;
 const previous=state.schedules.filter(rule=>rule.from<p.from).sort((a,b)=>a.from.localeCompare(b.from)).at(-1);
 const days=(p.weekdays||[p.weekday]).map(Number);
 const start=Date.parse(p.from),end=Math.min(Date.parse(now),start+7*86400000);
 for(let date=start;date<end;date+=86400000){
  const weekday=new Date(date).getUTCDay();
  const oldTime=scheduleDays(previous).includes(weekday)?previous.time:null;
  if(oldTime!==(days.includes(weekday)?p.time:null))return p;
 }
 return {...p,from:now};
}

function rebased(command,desired,state){
 const {type,payload:p}=command;
 let payload=p;
 switch(type){
 case 'settings':payload={...desired,beforeCollectiveType:collectiveType(state)};break;
 case 'schedule':payload=schedulePayload(p,state);break;
 case 'memberEdit':payload={memberId:p.memberId,...desired};break;
 case 'memberDelete':payload={...p,before:memberDeletionSnapshot(state,memberAt(state,p))};break;
 case 'eventDelete':payload={...p,before:eventDeletionSnapshot(state,eventAt(state,p.eventId))};break;
 case 'eventStatus':case 'phase':payload={...p,...desired};break;
 case 'marks':payload={...p,changes:p.changes.map(c=>({memberId:c.memberId,before:state.marks[p.eventId]?.[c.memberId]||null,value:desired[c.memberId]})).filter(c=>!equal(c.before,c.value))};break;
 case 'repertoireSave':payload={...p,meeting:desired,beforeVersion:meetingAt(state,p)?.version??null};break;
 case 'repertoireDelete':payload={...p,beforeVersion:meetingAt(state,p)?.version??null};break;
 case 'singingSave':payload={...p,day:desired,beforeVersion:serviceAt(state,p)?.version??null};break;
 case 'singingDelete':payload={...p,beforeVersion:serviceAt(state,p)?.version??null};break;
 case 'singingPersonAdd':case 'singingPersonRemove':payload={...p,beforeVersion:state.singing?.settingsVersion||0};break;
 case 'repertoireTitleRename':{
  const occurrences=[];
  for(const [key,title] of Object.entries(desired)){
   const [meetingId,itemId]=JSON.parse(key);
   const item=state.repertoire?.meetings.find(m=>m.id===meetingId)?.items.find(i=>i.id===itemId);
   if(!item)throw new DomainError('Произведение удалено из этой встречи.',409);
   if(item.title!==title)occurrences.push({meetingId,itemId,before:item.title});
  }
  payload={...p,beforeTitleVersion:state.repertoire?.titleVersion||0,occurrences};
  break;
 }
 }
 return {...command,payload};
}

const atomicTypes=new Set(['member','memberDelete','event','eventDelete','phase','eventStatus','repertoireDelete','singingDelete','conductorEdit','conductorAdd','conductorDelete']);
function mergeTarget(item,before,local,server,choose,uncertain){
 const type=item.command.type,field=fieldNames[type];
 if(atomicTypes.has(type)&&!equal(local,before)&&!equal(local,server)&&(uncertain||!equal(server,before)))return choose(field,local,server);
 // Two editors may independently fill the same previously empty meeting.
 // Both started with an empty list and blank optional fields.
 if(before===null&&plain(local)&&plain(server)&&local.id===server.id){
  if(type==='repertoireSave')before={items:[],notes:'',label:'',participation:'unknown'};
  if(type==='singingSave')before={items:[],regent:'',pianist:''};
 }
 return merge(before,local,server,field,choose,uncertain);
}
const guardedLegacy=new Set(['marks','member','event','repertoireSave','singingSave','singingDelete','singingPersonAdd','singingPersonRemove','memberDelete','eventDelete']);
function legacyEdit(item,doc,user,server){
 const {command}=item,{type,payload:p}=command,state=doc.state;
 if(type==='marks'){
  return {before:Object.fromEntries(p.changes.map(c=>[c.memberId,c.before??null])),local:Object.fromEntries(p.changes.map(c=>[c.memberId,c.value]))};
 }
 if(type==='memberDelete'||type==='eventDelete')return {before:JSON.parse(p.before),local:null};
 // Entries from the previous release lack per-field snapshots. Their original
 // guard can still prove that an edit applies, even at a newer choir revision.
 try{
  const next=applyCommand(state,command,user,true,doc.id);
  const edit=captureEdit(state,next,command);
  if(doc.revision===item.expectedRevision||guardedLegacy.has(type))return edit;
  return {before:undefined,local:edit.local};
 }catch(e){if(!(e instanceof DomainError)||![400,404,409].includes(e.status))throw e;}
 let local;
 switch(type){
 case 'repertoireSave':local=withoutVersion(p.meeting);break;
 case 'singingSave':local=withoutVersion(p.day);break;
 case 'repertoireDelete':case 'singingDelete':local=null;break;
 case 'singingPersonAdd':case 'singingPersonRemove':
  return {before:type==='singingPersonAdd'?null:p.name,local:type==='singingPersonAdd'?p.name:null};
 case 'eventStatus':local={status:p.status,reason:p.reason||''};break;
 case 'settings':case 'memberEdit':{
  const keys=type==='settings'?['name','lateEnabled','timezone','collectiveType']:['name','voice','phone','birthday'];
  local={...server,...Object.fromEntries(keys.filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]]))};break;
 }
 case 'repertoireTitleRename':local=Object.fromEntries(Object.keys(server).map(key=>[key,p.title]));break;
 case 'conductorAdd':case 'conductorEdit':case 'conductorDelete':local={before:null,name:p.name||null};break;
 case 'schedule':local=[{from:p.from,weekdays:(p.weekdays||[p.weekday]).map(Number),time:p.time}];break;
 default:local=p;
 }
 return {before:undefined,local};
}
export function prepareEntry(item,doc,user){
 const {command}=item;
 if(doc.state.applied?.includes(command.id))return {command:null};
 const {type,payload:p}=command;
 // Old clients had no explicit send marker. Conservatively allow for a lost
 // acknowledgement once the server's bounded receipt window has rolled over.
 const attempted=item.edit?item.attemptedRevision:item.expectedRevision;
 const expired=Number.isSafeInteger(attempted)?doc.revision-attempted>=1000:!item.edit&&doc.state.applied?.length>=1000;
 if(expired){
  if(type==='member'&&p.memberId===command.id&&memberAt(doc.state,p))return {command:null};
  if(type==='phase'&&p.recordedAt&&memberAt(doc.state,p)?.history.some(h=>h.from===p.from&&h.recordedAt===p.recordedAt&&h.status===p.status&&h.level===p.level&&h.reason===(p.reason||'').trim()))return {command:null};
 }
 const state=doc.state,server=subject(state,command,item.edit?.before);
 const {before,local}=item.edit||legacyEdit(item,doc,user,server);
 const changes=[],choose=decider(item,changes);
 const protectedCells={};
 let restriction;
 // One cancelled meeting or departed member can make a previously valid mark
 // impossible. Keep other members' independent marks when taking the server version.
 if(type==='marks'&&item.edit?.conditions){
  const currentConditions=markConditions(state,p);
  for(const c of p.changes){
   const id=c.memberId,current=currentConditions[id];
   if(equal(item.edit.conditions[id],current)||equal(local[id],server[id]))continue;
   const restricted=current.meeting!=='available'||current.member!=='active'||!current.eligible||c.value?.[1]&&!current.lateEnabled;
   if(!restricted)continue;
   if(!restriction){
    try{applyCommand(state,{...command,payload:{...p,changes:[{...c,before:server[id]}]}},user,true,doc.id);}
    catch(e){if(!(e instanceof DomainError)||![400,404,409].includes(e.status))throw e;restriction=e.message;}
   }
   if(restriction){
    choose('marks.'+id+'.eligibility',local[id],{...current,mark:server[id]});
    Object.defineProperty(protectedCells,id,{value:server[id],enumerable:true});
   }
  }
 }
 const uncertain=expired&&!equal(local,server);
 const intended=type==='marks'?{...local,...protectedCells}:local;
 const mergeDesired=decide=>mergeTarget(item,before,intended,server,decide,uncertain);
 const desired=mergeDesired(choose);
 const validate=target=>{
  if(equal(target,server))return {command:null};
  const rebasedCommand=rebased(command,target,state);
  const next=applyCommand(state,rebasedCommand,user,true,doc.id);
  return {command:rebasedCommand,next};
 };
 if(changes.length){
  if(restriction){
   const actionable=changes.filter(c=>!c.field.endsWith('.eligibility'));
   if(!actionable.length)report(doc,changes,{localUnavailable:true,reason:restriction});
   report(doc,actionable);
  }
  // Determine whether the local alternative is valid before offering it.
  try{validate(mergeDesired((field,mine)=>mine));}
  catch(e){
   if(!(e instanceof DomainError)||![400,404,409].includes(e.status))throw e;
   report(doc,changes,{localUnavailable:true,reason:e.message});
  }
  report(doc,changes);
 }
 // Ordinary validation errors without competing versions never become a choice.
 return validate(desired);
}
