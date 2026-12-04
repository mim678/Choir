// Data permissions are enforced before projecting state or applying a command.
import {repertoireCalendarEvents} from './repertoire.mjs';
import {collectiveType} from './collective-type.mjs';
export const SECTIONS = [
 ['attendance','Посещаемость'], ['members','Состав'], ['repertoire','Исполняемый репертуар'],
 ['singing','Общее пение'], ['statistics','Статистика'],
];
export const permissionsAt = level => Object.fromEntries(SECTIONS.map(([key])=>[key,level]));
export function validPermissions(value) {
 return !!value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).length===SECTIONS.length && SECTIONS.every(([k])=>['none','view','edit'].includes(value[k]));
}
export function accessFor(state,actor,owner=false) {
 if(owner)return permissionsAt('edit');
 // Existing assistants keep their previous access until the owner changes it.
 const value=state.editorPermissions?.[actor];
 return value===undefined?permissionsAt('edit'):validPermissions(value)?{...value}:permissionsAt('none');
}
export const canView=(access,section)=>['view','edit'].includes(access?.[section]);
export const hasAccess=access=>SECTIONS.some(([key])=>canView(access,key));
export const canEdit=(access,section)=>access?.[section]==='edit';
const ownerCommands=['settings','schedule','share','invite','revokeEditor','editorAccess','import','repertoireImport'];
const commandSections={marks:'attendance',event:'attendance',eventStatus:'attendance',eventDelete:'attendance',member:'members',memberEdit:'members',memberDelete:'members',phase:'members',repertoireSave:'repertoire',repertoireTitleRename:'repertoire',repertoireDelete:'repertoire',conductorAdd:'repertoire',conductorEdit:'repertoire',conductorDelete:'repertoire',singingSave:'singing',singingDelete:'singing',singingPersonAdd:'singing',singingPersonRemove:'singing'};
export function commandAllowed(state,type,payload,actor,owner=false) {
 if(owner)return true;
 if(ownerCommands.includes(type))return false;
 const access=accessFor(state,actor);
 if(!canEdit(access,commandSections[type]))return false;
 return true;
}
export function visibleState(state,access,owner=false){
 if(owner)return structuredClone(state);
 const attendance=canView(access,'attendance'),members=canView(access,'members'),rep=canView(access,'repertoire');
 const result={name:state.name,collectiveType:collectiveType(state),timezone:state.timezone,lateEnabled:state.lateEnabled,
  members:members?structuredClone(state.members):attendance?state.members.map(m=>({id:m.id,name:m.name,voice:m.voice,history:m.history.map(h=>({from:h.from,status:h.status,level:h.level,scope:h.scope}))})):[],
  events:attendance?structuredClone(state.events):rep?state.events.filter(e=>!e.deleted).map(e=>({id:e.id,date:e.date,time:e.time,kind:e.kind,title:e.title,status:e.status,reason:e.reason,source:e.source,...(e.systemTitle?{systemTitle:e.systemTitle}:{})})):[],
  schedules:attendance||rep?structuredClone(state.schedules):[],marks:attendance?structuredClone(state.marks):{},
  share:{enabled:false,names:false},editors:[],invite:null,applied:[],audit:[]};
 if(rep){result.repertoire=structuredClone(state.repertoire);result.conductors=structuredClone(state.conductors);result.removedConductors=structuredClone(state.removedConductors);}
 // Attendance tombstones are private. Exclude the repertoire they suppress before projecting the calendar.
 if(rep&&!attendance&&result.repertoire&&state.events.some(e=>e.deleted)){
  const events=repertoireCalendarEvents(state);
  result.repertoire.meetings=result.repertoire.meetings.filter(m=>events.has(m.id));
 }
 if(canView(access,'singing'))result.singing=structuredClone(state.singing);
 return result;
}

export function availableFrom(state,access,asOf){
 const dates=[asOf];
 if(canView(access,'attendance')||canView(access,'statistics'))dates.push(...state.events.filter(e=>!e.deleted).map(e=>e.date));
 if(canView(access,'members'))dates.push(...state.members.flatMap(m=>m.history.map(h=>h.from)));
 if(canView(access,'repertoire'))dates.push(...(state.repertoire?.meetings||[]).map(m=>m.date));
 if(canView(access,'singing'))dates.push(...(state.singing?.days||[]).filter(d=>!d.deleted).map(d=>d.date));
 return dates.sort()[0];
}
