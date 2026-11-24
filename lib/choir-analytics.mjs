import {statistics, today, date} from './domain.mjs';
import {linkedCalendar} from './meeting-links.mjs';
import {titleKey} from './repertoire.mjs';
import {formatSongTitle} from './song-title-format.mjs';

const DAY = 86400000;
const at = d => Date.parse(d+'T12:00:00Z');
const iso = t => new Date(t).toISOString().slice(0,10);
const round = n => Math.round(n*10)/10;
const rate = (n,d) => d ? round(n/d*100) : null;
const lastDay = (year,month) => new Date(Date.UTC(year,month,0)).getUTCDate();
const shiftYear = d => {
 const [y,m,day]=d.split('-').map(Number);
 return `${String(y-1).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(Math.min(day,lastDay(y-1,m))).padStart(2,'0')}`;
};
export function comparisonPeriod(from,to) {
 date(from);date(to);
 if(from>to)throw new Error('Начало периода позже конца');
 const [y,m]=from.split('-').map(Number);
 // Full years and year-to-date use the same calendar interval of the previous year.
 if(from===`${y}-01-01`&&to.startsWith(`${y}-`))return {from:shiftYear(from),to:shiftYear(to),kind:'year'};
 if(from.endsWith('-01')&&from.slice(0,7)===to.slice(0,7)){
  const d=new Date(at(from));d.setUTCMonth(d.getUTCMonth()-1);
  const start=iso(d),endDay=Number(to.slice(8))===lastDay(y,m)?lastDay(d.getUTCFullYear(),d.getUTCMonth()+1):Math.min(Number(to.slice(8)),lastDay(d.getUTCFullYear(),d.getUTCMonth()+1));
  return {from:start,to:start.slice(0,8)+String(endDay).padStart(2,'0'),kind:'month'};
 }
 const days=Math.round((at(to)-at(from))/DAY)+1;
 return {from:iso(at(from)-days*DAY),to:iso(at(from)-DAY),kind:'days'};
}
const blank = key => ({key,present:0,absent:0,excused:0,unknown:0,late:0,minutes:0,knownMinutes:0,held:0,heldWithMarks:0,cancelled:0,rehearsals:0,services:0,concerts:0,performances:0,practiced:0,repertoireServices:0,repertoireRehearsals:0,commonSongs:0,commonDays:0,songs:new Set()});
const finish = b => ({...b,songs:undefined,uniqueSongs:b.songs.size,percent:rate(b.present,b.present+b.absent),lateRate:rate(b.late,b.present),averagePresent:b.heldWithMarks?round(b.present/b.heldWithMarks):null,averageMinutes:b.knownMinutes?round(b.minutes/b.knownMinutes):null});
function periodData(s,stats,asOf) {
 const months=new Map(),years=new Map(),total=blank('total'),topSongs=new Map();
 const start=stats.from.slice(0,7),end=stats.to.slice(0,7);
 // Bound empty axis generation for unusually long custom ranges; real records are never omitted.
 const span=(Number(end.slice(0,4))-Number(start.slice(0,4)))*12+Number(end.slice(5))-Number(start.slice(5));
 if(span<=240)for(let i=0;i<=span;i++){
  const d=new Date(at(start+'-01'));d.setUTCMonth(d.getUTCMonth()+i);const key=iso(d).slice(0,7);months.set(key,blank(key));
 }
 const targets=d=>{
  const month=d.slice(0,7),year=d.slice(0,4);
  if(!months.has(month))months.set(month,blank(month));if(!years.has(year))years.set(year,blank(year));
  return [total,months.get(month),years.get(year)];
 };
 for(const key of months.keys())if(!years.has(key.slice(0,4)))years.set(key.slice(0,4),blank(key.slice(0,4)));
 const durations=new Map();
 const durationBuckets=[{key:'До 5 мин.',count:0},{key:'6–15 мин.',count:0},{key:'16–30 мин.',count:0},{key:'Больше 30 мин.',count:0},{key:'Без времени',count:0}];
 for(const r of stats.rows)r.attendance.forEach((c,i)=>{
  if(c.status!=='present'||!c.late)return;
  const known=Number.isFinite(c.minutes),d=durations.get(i)||{known:0,minutes:0};
  if(known){d.known++;d.minutes+=c.minutes}durations.set(i,d);
  durationBuckets[!known?4:c.minutes<=5?0:c.minutes<=15?1:c.minutes<=30?2:3].count++;
 });
 for(const [i,e] of stats.events.entries())for(const b of targets(e.date)){
  if(e.status==='cancelled'){b.cancelled++;continue}
  b.held++;if(e.present+e.absent+e.excused>0)b.heldWithMarks++;b[({rehearsal:'rehearsals',service:'services',concert:'concerts'})[e.kind]]++;
  for(const k of ['present','absent','excused','unknown','late'])b[k]+=e[k];
  b.knownMinutes+=durations.get(i)?.known||0;b.minutes+=durations.get(i)?.minutes||0;
 }
 const meetings=s.repertoire?.meetings||[];
 // Reuse the one-to-one reconciliation, including deleted events and explicit links.
 const linked=new Map(linkedCalendar(s.events,meetings).filter(e=>e.repertoireId).map(e=>[e.repertoireId,e]));
 for(const m of meetings){
  if(m.date<stats.from||m.date>stats.to||m.date>asOf||m.participation==='no')continue;
  const event=linked.get(m.id);if(!event||event.status==='cancelled')continue;
  const unique=new Map(m.items.filter(i=>i.title?.trim()).map(i=>{const title=formatSongTitle(i.title);return [titleKey(title),title]}));
  if(!unique.size)continue;
  for(const b of targets(m.date)){
   if(m.kind==='service'){b.repertoireServices++;b.performances+=unique.size;for(const key of unique.keys())b.songs.add(key)}
   else {b.repertoireRehearsals++;b.practiced+=unique.size}
  }
  if(m.kind==='service')for(const [key,title] of unique){const song=topSongs.get(key)||{title,count:0};song.count++;topSongs.set(key,song)}
 }
 // Congregational singing remains a separate source; its titles are never merged with choir works.
 for(const d of s.singing?.days||[]){
  if(d.date<stats.from||d.date>stats.to||d.date>asOf)continue;
  const count=d.items.filter(i=>i.value?.trim()).length;if(!count)continue;
  for(const b of targets(d.date)){b.commonDays++;b.commonSongs+=count}
 }
 return {total:finish(total),months:[...months.values()].sort((a,b)=>a.key.localeCompare(b.key)).map(finish),years:[...years.values()].sort((a,b)=>a.key.localeCompare(b.key)).map(finish),topSongs:[...topSongs.values()].sort((a,b)=>b.count-a.count||a.title.localeCompare(b.title,'ru')),durationBuckets};
}
const rowMetrics = r => {
 const lateCells=r?.attendance.filter(c=>c.status==='present'&&c.late)||[],known=lateCells.filter(c=>Number.isFinite(c.minutes));
 return {present:r?.present||0,late:r?.late||0,rate:rate(r?.late||0,r?.present||0),minutes:known.reduce((n,c)=>n+c.minutes,0),knownMinutes:known.length,averageMinutes:known.length?round(known.reduce((n,c)=>n+c.minutes,0)/known.length):null};
};
export function choirAnalytics(s,current,{names=true,asOf=today(s.timezone),repertoire=true}={}) {
 const comparison=comparisonPeriod(current.from,current.to),previous=statistics(s,comparison.from,comparison.to);
 const data=periodData(s,current,asOf),before=periodData(s,previous,asOf);
 const previousRows=new Map(previous.rows.map(r=>[r.id,r])),currentRows=new Map(current.rows.map(r=>[r.id,r]));
 const lateRows=names?[...new Map([...previous.rows,...current.rows].map(r=>[r.id,r])).values()].map(r=>{
  const now=rowMetrics(currentRows.get(r.id)),was=rowMetrics(previousRows.get(r.id));
  return {name:r.name,voice:r.voice,...now,previous:was,dates:(currentRows.get(r.id)?.attendance||[]).flatMap((c,i)=>c.status==='present'&&c.late?[{date:current.events[i].date,time:current.events[i].time,minutes:c.minutes}]:[])};
 }).filter(r=>r.late||r.previous.late).sort((a,b)=>b.late-a.late||(b.rate||0)-(a.rate||0)||a.name.localeCompare(b.name,'ru')):[];
 const voices=new Map();
 for(const r of current.rows){
  const label=r.voice?.trim()||'Без партии',key=label.toLocaleLowerCase('ru-RU');
  const v=voices.get(key)||{key:label,present:0,absent:0,late:0};v.present+=r.present;v.absent+=r.absent;v.late+=r.late;voices.set(key,v);
 }
 const result={...data,comparison:{...comparison,total:before.total},lateRows,voices:[...voices.values()].map(v=>({...v,percent:rate(v.present,v.present+v.absent),lateRate:rate(v.late,v.present)})),events:[...current.events].reverse().filter(e=>e.status==='held').map(e=>({key:e.date+' '+e.time,present:e.present,absent:e.absent,late:e.late,percent:e.percent,lateRate:rate(e.late,e.present)})),hasRecordedAttendance:current.present+current.absent+current.excused>0,previousHasRecordedAttendance:previous.present+previous.absent+previous.excused>0};
 // Public attendance links do not grant access to the separate repertoire or singing archive.
 if(!repertoire){
  const strip=b=>{const {performances,practiced,repertoireServices,repertoireRehearsals,commonSongs,commonDays,uniqueSongs,...rest}=b;return rest};
  result.total=strip(result.total);result.comparison.total=strip(result.comparison.total);result.months=result.months.map(strip);result.years=result.years.map(strip);result.topSongs=[];
 }
 return {...result,repertoireAvailable:repertoire};
}
