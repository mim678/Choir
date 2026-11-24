import {date,expected,phase} from './domain.mjs';

// One-time, owner-authorized correction of launch-day exits, never a scheduled
// inference of who has left. The first missed rehearsal bounds the known date.
export function planDepartureHistory(state,{asOf,markedFrom,minDays=60,minMeetings=6}={}) {
 date(asOf);date(markedFrom);
 if(markedFrom>asOf||!Number.isInteger(minDays)||minDays<1||!Number.isInteger(minMeetings)||minMeetings<2)throw Error('Некорректный период сверки');
 const events=state.events.filter(e=>!e.deleted&&e.status==='held'&&e.date<=asOf);
 const rehearsalDates=[...new Set(events.filter(e=>e.kind==='rehearsal'&&Object.keys(state.marks[e.id]||{}).length).map(e=>e.date))].sort();
 const changes=[],skipped=[];
 for(const member of state.members){
  const history=[...member.history].sort((a,b)=>a.from.localeCompare(b.from));
  const current=phase(member,asOf);
  if(current?.status!=='left'||current.from<markedFrom||current.from>asOf||current.departureCorrection)continue;
  const skip=reason=>skipped.push({memberId:member.id,name:member.name,reason});
  // Include presence at any meeting kind, even if it was not yet completed.
  const present=state.events.filter(e=>!e.deleted&&e.status!=='cancelled'&&e.date<=asOf&&state.marks[e.id]?.[member.id]?.[0]==='present').sort((a,b)=>a.date.localeCompare(b.date));
  const lastPresent=present.at(-1)?.date;
  if(!lastPresent){skip('Нет подтверждённого посещения');continue;}
  const missed=rehearsalDates.filter(d=>d>lastPresent&&d<current.from),from=missed[0];
  if(!from||missed.length<minMeetings||(Date.parse(asOf)-Date.parse(lastPresent))/86400000<minDays){skip('Недостаточно данных о длительном отсутствии');continue;}
  const recentExit=h=>h.status==='left'&&h.from>=markedFrom&&h.from<=asOf;
  if(history.some(h=>h.from>=from&&!h.inferred&&!recentExit(h))){skip('После предполагаемого выбытия есть ручное изменение состава');continue;}
  // Inferred pauses/returns in this final absence are superseded by the owner's
  // confirmed exit. Their exact originals remain in the correction audit.
  const after=history.filter(h=>!(h.from>=from&&(h.inferred||recentExit(h))));
  after.push({...current,from,inferred:true,departureCorrection:{originalFrom:current.from,lastPresent,firstMissed:from}});
  after.sort((a,b)=>a.from.localeCompare(b.from));
  const proposed={...member,history:after};
  if(present.some(e=>expected(member,e)!==expected(proposed,e)))throw Error('Коррекция меняет подтверждённое посещение: '+member.id);
  if(phase(proposed,asOf)?.status!=='left')throw Error('Не сохранён статус выбытия');
  changes.push({memberId:member.id,name:member.name,lastPresent,from,originalFrom:current.from,missedMeetings:missed.length,before:member.history,after});
 }
 return {rule:{asOf,markedFrom,minDays,minMeetings},changes,skipped};
}
