import {phase, expected, date} from './domain.mjs';
const dayMs=86400000;
const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/dayMs);
export const DEFAULT_PAUSE_RULE={minDays:60,minMeetings:6};

// An explicit, one-time reconciliation of the imported archive, never an automatic
// background status change. Blank cells are evidence only while the choir meets.
export function planMembershipHistory(state,{asOf,minDays=60,minMeetings=6}={}) {
 date(asOf);
 if(!Number.isInteger(minDays)||minDays<1||!Number.isInteger(minMeetings)||minMeetings<2)throw Error('Некорректный порог паузы');
 const events=state.events.filter(e=>e.status==='held'&&e.kind==='rehearsal'&&e.date<=asOf&&Object.keys(state.marks[e.id]||{}).length);
 const dates=[...new Set(events.map(e=>e.date))].sort();
 const changes=[],joined=[],skipped=[];
 for(const member of state.members){
  const history=[...member.history].sort((a,b)=>a.from.localeCompare(b.from)),initial=history[0];
  // The import left this provenance marker. Manual rosters and edited joins stay authoritative.
  if(!initial?.reason?.startsWith('Начало известных отметок из таблицы'))continue;
  const marked=state.events.filter(e=>e.status!=='cancelled'&&e.date<=asOf&&state.marks[e.id]?.[member.id]).sort((a,b)=>a.date.localeCompare(b.date));
  if(!marked.length)continue;
  const first=marked[0].date;
  if(first>dates[0])joined.push({memberId:member.id,name:member.name,from:first,alreadyCorrect:initial.from===first});
  // This project's import already set joins from first marks. Do not guess over edited dates.
  if(initial.from!==first){skipped.push({memberId:member.id,reason:'Дата вступления отличается от первой отметки; сохранена ручная история'});continue;}
  const additions=[],pauses=[];
  const hasMark=d=>marked.some(e=>e.date===d);
  for(let i=0;i<dates.length;){
   if(dates[i]<=first||hasMark(dates[i])){i++;continue;}
   const begin=i;
   while(i<dates.length&&!hasMark(dates[i]))i++;
   const from=dates[begin],last=dates[i-1],resume=dates[i]||null;
   const prior=marked.filter(e=>e.date<from),previous=prior.at(-1);
   if(!previous||!prior.some(e=>state.marks[e.id][member.id][0]==='present'))continue;
   const blankDays=days(previous.date,last),meetings=i-begin;
   if(blankDays<minDays||meetings<minMeetings)continue;
   // Any mark on another kind/date also prevents exclusion of evidence.
   if(marked.some(e=>e.date>=from&&(!resume||e.date<resume)))continue;
   const before=phase(member,from);
   if(before?.status!=='active')continue;
   if(history.some(h=>h.from>=from&&h.from<=(resume||last))){skipped.push({memberId:member.id,from,reason:'Внутри интервала есть ручное изменение статуса'});continue;}
   additions.push({...before,from,status:'paused',reason:`По истории отметок: ${meetings} спевок без отметок, ${blankDays} дней с последней отметки.`,inferred:true});
   if(resume)additions.push({...phase(member,resume),from:resume,status:'active',reason:'Возвращение по первой отметке после длительного перерыва.',inferred:true});
   pauses.push({from,to:resume,meetings,days:blankDays});
  }
  if(!additions.length)continue;
  const after=[...history,...additions].sort((a,b)=>a.from.localeCompare(b.from));
  // No recorded attendance may change meaning, including excluded archive marks.
  const proposed={...member,history:after};
  for(const event of state.events)if(state.marks[event.id]?.[member.id]&&expected(member,event)!==expected(proposed,event))throw Error('Пауза меняет существующую отметку: '+member.id);
  changes.push({memberId:member.id,name:member.name,before:member.history,after,pauses,currentBefore:phase(member,asOf)?.status,currentAfter:phase(proposed,asOf)?.status});
 }
 return {rule:{minDays,minMeetings,asOf},joined,changes,skipped};
}
