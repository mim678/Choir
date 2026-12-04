import {repertoireEventTitle} from './meeting-links.mjs';
import {date, text, DomainError, calendar} from './domain.mjs';
import {formatSongTitle} from './song-title-format.mjs';
const fail=(message,status=400)=>{throw new DomainError(message,status)};
const optional=(v,max)=>v===undefined||typeof v==='string'&&!v.trim()?'':text(v,max);
const id=v=>{const result=text(v,100);if(['__proto__','constructor','prototype'].includes(result))fail('Недопустимый идентификатор');return result};
export const titleKey=value=>value.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru').replace(/ё/g,'е');
export const songIdentity=value=>titleKey(formatSongTitle(value));
// The same identity is used by the catalog and statistics, including legacy book references.
export function renameRepertoireTitle(s,p){
 const r=s.repertoire, before=text(p.before,500), title=formatSongTitle(text(p.title,500)).replace(/\s+/g,' ');
 if((r?.titleVersion||0)!==p.beforeTitleVersion)fail('Названия уже изменены на другом устройстве. Закройте форму и выберите произведение заново.',409);
 const oldKey=songIdentity(before),newKey=songIdentity(title),titles=calendarSongTitles(s);
 let selected=null;
 if(p.occurrences!==undefined){
  if(!Array.isArray(p.occurrences)||!p.occurrences.length)fail('Выберите произведение');
  selected=new Map(p.occurrences.map(o=>[JSON.stringify([id(o?.meetingId),id(o?.itemId)]),text(o?.before,500)]));
 }else if(!titles.some(t=>songIdentity(t)===oldKey))fail('Произведение уже переименовано. Закройте форму и обновите список.',409);
 const matches=t=>[oldKey,newKey].includes(songIdentity(t));
 for(const meeting of r?.meetings||[]){
  let changed=false;
  for(const item of meeting.items){
   if(selected){
    const key=JSON.stringify([meeting.id,item.id]);
    if(!selected.has(key))continue;
    if(selected.get(key)!==item.title)fail('Названия уже изменены на другом устройстве. Закройте форму и выберите произведение заново.',409);
    selected.delete(key);
   }else if(!matches(item.title))continue;
   if(item.title!==title){item.title=title;changed=true;}
  }
  if(changed)meeting.version=(meeting.version||0)+1;
 }
 if(selected?.size)fail('Произведение уже переименовано. Закройте форму и обновите список.',409);
 r.titles=calendarSongTitles(s);
 r.titleVersion=(r.titleVersion||0)+1;
}
export function songTitles(repertoire){
 const titles=new Map();
 for(const value of [...(repertoire?.titles||[]),...(repertoire?.meetings||[]).flatMap(m=>m.items.map(i=>i.title))]){
  const title=text(value,500),key=titleKey(title);if(!titles.has(key))titles.set(key,title);
 }
 if(titles.size>10000)fail('Не более 10000 сохранённых названий');
 return [...titles.values()].sort((a,b)=>a.localeCompare(b,'ru'));
}
// Resolve the same events as the repertoire editor, including legacy links and deleted events.
export function repertoireCalendarEvents(state){
 const meetings=state.repertoire?.meetings||[],byMonth=new Map(),events=new Map();
 for(const {date} of meetings){
  const month=date.slice(0,7),range=byMonth.get(month);
  if(!range)byMonth.set(month,{from:date,to:date});
  else {if(date<range.from)range.from=date;if(date>range.to)range.to=date;}
 }
 for(const {from,to} of byMonth.values()){
  for(const event of calendar(state,from,to)){
   if(event.repertoireId&&['service','rehearsal'].includes(event.kind))events.set(event.repertoireId,event);
  }
 }
 return events;
}
export function calendarSongTitles(state,events=repertoireCalendarEvents(state)){
 const meetings=(state.repertoire?.meetings||[]).filter(m=>events.has(m.id));
 return songTitles({titles:meetings.flatMap(m=>m.items.map(item=>formatSongTitle(item.title)))});
}
export function matchingTitles(titles,query){const key=titleKey(query);return key?titles.filter(t=>titleKey(t).startsWith(key)).slice(0,12):[]}
export function suggestionTitles(personal,shared){return songTitles({titles:[...shared,...personal]})}
export function validateMeeting(m){
 if(!m||typeof m!=='object')fail('Некорректная встреча');
 if(!['service','rehearsal'].includes(m.kind))fail('Выберите собрание или спевку');
 if(!['yes','no','unknown'].includes(m.participation))fail('Укажите участие хора');
 if(!Array.isArray(m.items)||m.items.length>100)fail('Не более 100 произведений на встречу');
 const ids=new Set();
 const items=m.items.map(item=>{
  if(!item||typeof item!=='object')fail('Некорректное произведение');const key=id(item.id);if(ids.has(key))fail('Повторное произведение');ids.add(key);
  return {id:key,title:text(item.title,500),rehearsedBy:optional(item.rehearsedBy,200),conductedBy:optional(item.conductedBy,200)};
 });
 if(m.time!==undefined&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(m.time))fail('Укажите время');
 return {...(m.eventId?{eventId:id(m.eventId)}:{}),...(m.time?{time:m.time}:{}),id:id(m.id),date:date(m.date),kind:m.kind,label:optional(m.label,120),participation:m.participation,notes:optional(m.notes,8000),items};
}
export function validateRepertoireImport(bundle){
 if(bundle?.format!=='choir-repertoire-v1'||!Array.isArray(bundle.meetings)||bundle.meetings.length>3000)fail('Нужен архив choir-repertoire-v1');
 const sourceId=id(bundle.sourceId),ids=new Set();
 const meetings=bundle.meetings.map(raw=>{
  const m=validateMeeting(raw);if(ids.has(m.id))fail('Повторная встреча');ids.add(m.id);
  if(raw.source){
   const src=raw.source;
   if(!Number.isInteger(src.sheetId)||!Array.isArray(src.rows)||src.rows.length>200||!Array.isArray(src.warnings)||src.warnings.length>10)fail('Некорректный источник');
   m.source={sheet:text(src.sheet,150),sheetId:src.sheetId,dateCell:text(src.dateCell,20),rows:src.rows.map(r=>({cell:text(r.cell,20),text:(text(r.text,2000),r.text)})),warnings:src.warnings.map(w=>text(w,500))};
  }
  return m;
 });
 return {sourceId,meetings};
}
// Revision retries may follow unrelated attendance changes. Compare the meeting version
// as well, so a stale editor can never overwrite another conductor's repertoire.
export function applyRepertoire(s,type,p,{preserveAttendance=false}={}){
 const r=s.repertoire||{meetings:[],imports:[]};
 if(type==='repertoireImport'){
  const data=validateRepertoireImport(p.data);
  if(r.imports.includes(data.sourceId))fail('Эта таблица уже перенесена');
  const ids=new Set(r.meetings.map(m=>m.id));if(data.meetings.some(m=>ids.has(m.id)))fail('Встречи из архива уже существуют');
  r.meetings.push(...data.meetings.map(m=>({...m,version:1})));r.imports.push(data.sourceId);
 }else{
  const key=id(p.meetingId||p.meeting?.id),index=r.meetings.findIndex(m=>m.id===key),current=r.meetings[index];
  if((current?.version??null)!==(p.beforeVersion??null))fail('Репертуар этой встречи изменён на другом устройстве. Откройте встречу заново.',409);
  if(type==='repertoireDelete'){
   const event=current?calendar(s,current.date,current.date).find(e=>e.repertoireId===current.id):p.eventId&&calendar(s,date(p.date),p.date).find(e=>e.id===p.eventId);
   if(!current&&!event)fail('Встреча не найдена',404);
   if(!current&&event?.repertoireId)fail('Встреча изменена на другом устройстве. Откройте её заново.',409);
   if(event&&!preserveAttendance){const stored=s.events.find(e=>e.id===event.id);const removed={...event,deleted:true};delete removed.repertoireId;if(stored)Object.assign(stored,removed);else s.events.push(removed)}
   if(current)r.meetings.splice(index,1);
  }else{
   const meeting=validateMeeting(p.meeting);
   if(meeting.id!==key)fail('Идентификаторы встречи не совпадают');
   let event=current?calendar(s,current.date,current.date).find(e=>e.repertoireId===current.id):meeting.eventId?calendar(s,meeting.date,meeting.date).find(e=>e.id===meeting.eventId):null;
   if(meeting.eventId&&!event)fail('Встреча удалена или недоступна. Откройте календарь заново.',409);
   if(event&&(event.date!==meeting.date||event.kind!==meeting.kind||event.repertoireId&&event.repertoireId!==meeting.id))fail('Встреча уже связана с другим репертуаром',409);
   if(!event){event={id:'repertoire:'+meeting.id,date:meeting.date,time:meeting.time||'19:00',kind:meeting.kind,...repertoireEventTitle(meeting),source:'extra',status:'planned',reason:''};if(s.events.some(e=>e.id===event.id))fail('Встреча была удалена. Создайте новую.',409);if(!preserveAttendance)s.events.push(event)}
   const next={...meeting,eventId:event.id,time:event.time,version:(current?.version||0)+1,...(current?.source?{source:current.source}:{})};
   if(index<0)r.meetings.push(next);else r.meetings[index]=next;
  }
 }
 if(r.meetings.length>3000)fail('Достигнут лимит встреч репертуара');
 s.repertoire=r;
 r.titles=calendarSongTitles(s);
}
