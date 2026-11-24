import {calendar,scheduleDays} from './domain.mjs';

// Keep each weekday in its own column, ordered by its first date in this month.
// Exceptional archive dates get a full row without changing the weekday columns.
export function repertoireMonth(state, month, dates) {
 const from=month+'-01',end=new Date(from+'T12:00:00Z');
 end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 const to=end.toISOString().slice(0,10);
 const schedules=[...state.schedules].sort((a,b)=>a.from.localeCompare(b.from));
 const active=schedules.filter(s=>s.from<=from).at(-1);
 const relevant=[...(active?[active]:[]),...schedules.filter(s=>s.from>from&&s.from<=to)];
 // Imported history can predate the first configured schedule.
 if(!relevant.length&&schedules.length)relevant.push(schedules[0]);
 const firstWeekday=new Date(from+'T12:00:00Z').getUTCDay();
 const weekdays=[...new Set([0,...relevant.flatMap(scheduleDays)])]
  .sort((a,b)=>(a-firstWeekday+7)%7-(b-firstWeekday+7)%7);
 const rows=[];let row=null,lastColumn=-1;
 for(const date of dates.filter(d=>d.startsWith(month))){
  const weekday=new Date(date+'T12:00:00Z').getUTCDay(),column=weekdays.indexOf(weekday);
  if(column<0){rows.push({extra:date});row=null;lastColumn=-1;continue;}
  if(!row||column<=lastColumn){row={dates:weekdays.map(()=>null)};rows.push(row);}
  row.dates[column]=date;lastColumn=column;
 }
 return {month,weekdays,rows};
}

export function repertoirePeriod(state, month) {
 const start=new Date(month+'-01T12:00:00Z');
 const months=Array.from({length:2},(_,i)=>{
  const d=new Date(start);d.setUTCMonth(start.getUTCMonth()+i);
  return d.toISOString().slice(0,7);
 });
 const end=new Date(start);end.setUTCMonth(start.getUTCMonth()+2);end.setUTCDate(0);
 const from=months[0]+'-01',to=end.toISOString().slice(0,10);
 // Use the same resolved, non-deleted meetings as the editor. Raw archive
 // dates can point to deleted events; concerts have no repertoire editor.
 const events=calendar(state,from,to).filter(e=>['service','rehearsal'].includes(e.kind));
 const dates=new Set(events.map(e=>e.date));
 // Sundays are selectable calendar dates, even without a meeting. Do not
 // synthesize events: opening a date must not create attendance or statistics.
 for(const d=new Date(start);d<=end;d.setUTCDate(d.getUTCDate()+1)){
  if(d.getUTCDay()===0)dates.add(d.toISOString().slice(0,10));
 }
 return {months,events,dates:[...dates].sort()};
}
