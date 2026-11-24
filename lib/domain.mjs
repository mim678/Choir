import {commandAllowed,validPermissions,permissionsAt,accessFor,canEdit} from './permissions.mjs';
import {DEFAULT_TIMEZONE,validTimezone} from './timezones.mjs';
import {choirAnalytics} from './choir-analytics.mjs';
import {applySinging,validateSinging} from './common-singing.mjs';
import {linkedCalendar} from './meeting-links.mjs';
import {conductorNames,canonicalConductorName,splitConductors} from './repertoire-statistics.mjs';
import {titleKey} from './repertoire.mjs';
import {applyRepertoire, validateRepertoireImport, songTitles, renameRepertoireTitle} from './repertoire.mjs';
export class DomainError extends Error { constructor(message,status=400){super(message);this.status=status;} }
const fail=(s,status=400)=>{throw new DomainError(s,status)};
export const uuid=()=>crypto.randomUUID();
export function text(v,max=120){if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail('Проверьте текст: поле обязательно, максимум '+max+' символов.');return v.trim();}
// Normalize legacy event headings for display without rewriting the archive.
export function eventTitle(value){const clean=String(value||'').replace(/(?<![а-яё])внепланов[а-яё]*(?![а-яё])/gi,'').replace(/\s+/g,' ').trim();return clean?clean[0].toLocaleUpperCase('ru-RU')+clean.slice(1):'Спевка';}
export function date(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T12:00:00Z'))||new Date(v+'T12:00:00Z').toISOString().slice(0,10)!==v)fail('Некорректная дата');return v;}
const one=(v,items)=>items.includes(v)?v:fail('Недопустимое значение');
const dayMs=86400000;
export function today(tz='Europe/Moscow'){return new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export function initial(name,timezone=DEFAULT_TIMEZONE){if(!validTimezone(timezone))fail('Неизвестный часовой пояс');return {name:text(name),timezone,lateEnabled:false,schedules:[],members:[],events:[],marks:{},share:{enabled:false,names:false,token:uuid()+uuid()},editors:[],invite:null,applied:[],audit:[]};}
export function phase(member,at){return [...member.history].filter(h=>h.from<=at).sort((a,b)=>a.from.localeCompare(b.from)).at(-1);}
export function expected(member,event){const p=phase(member,event.date);return !!p&&p.status==='active'&&(event.kind==='rehearsal'||p.level==='main');}
// Editing uses today's roster as well as historical eligibility. Reports use only the latter.
export function markable(member,event,asOf){return phase(member,asOf)?.status==='active'&&expected(member,event);}
export const scheduleDays=s=>Array.isArray(s?.weekdays)?s.weekdays:s&&Number.isInteger(s.weekday)?[s.weekday]:[];
export function calendar(state,from,to){date(from);date(to);if(from>to||Date.parse(to)-Date.parse(from)>dayMs*740)fail('Выберите период до двух лет');const result=new Map();for(let t=Date.parse(from+'T12:00:00Z');t<=Date.parse(to+'T12:00:00Z');t+=dayMs){const d=new Date(t),ds=d.toISOString().slice(0,10);const s=state.schedules.filter(s=>s.from<=ds).sort((a,b)=>a.from.localeCompare(b.from)).at(-1);if(s&&scheduleDays(s).includes(d.getUTCDay()))result.set('regular:'+ds,{id:'regular:'+ds,date:ds,time:s.time,kind:'rehearsal',title:'Спевка',source:'regular',status:'planned',reason:''});}for(const e of state.events)if(e.date>=from&&e.date<=to)result.set(e.id,e);return linkedCalendar([...result.values()],(state.repertoire?.meetings||[]).filter(m=>m.date>=from&&m.date<=to)).map(e=>({...e,title:eventTitle(e.title)}));}
function eventFor(s,id){let e=s.events.find(e=>e.id===id);if(e?.deleted)fail('Встреча удалена',409);if(!e){let d=id?.startsWith('regular:')?id.slice(8):s.repertoire?.meetings.find(m=>m.eventId===id||'repertoire:'+m.id===id)?.date;if(d){e=calendar(s,d,d).find(e=>e.id===id);if(e){e={...e};delete e.repertoireId;s.events.push(e)}}}if(!e)fail('Встреча не найдена',404);return e;}
function memberFor(s,id){return s.members.find(m=>m.id===id)||fail('Участник не найден',404);}
// Capture only the selected meeting, so retries after unrelated edits remain safe.
export function eventDeletionSnapshot(state,event){
 const meeting=state.repertoire?.meetings.find(m=>m.id===event.repertoireId);
 return JSON.stringify({event:[event.id,event.date,event.time,event.kind,event.title,event.status,event.reason||''],marks:Object.entries(state.marks[event.id]||{}).sort(([a],[b])=>a.localeCompare(b)),repertoire:meeting?[meeting.id,meeting.version??null]:null});
}
const time=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v)?v:fail('Укажите время');
const statusLabels=['active','paused','left'];
export function applyCommand(state,command,actor,isOwner=true){
 const s=structuredClone(state), {type,payload:p={},id}=command;
 if(!id||typeof id!=='string'||id.length>100)fail('Не указан идентификатор операции');
 if(!commandAllowed(s,type,p,actor,isOwner))fail('Нет права редактирования этого раздела. Обратитесь к владельцу хора.',403);
 if(s.applied.includes(id))return s;
 switch(type){
 case 'singingSave':case 'singingDelete':case 'singingPersonAdd':case 'singingPersonRemove':{applySinging(s,type,p);break;}
 case 'repertoireTitleRename':{renameRepertoireTitle(s,p);break;}
 case 'repertoireSave':case 'repertoireDelete':case 'repertoireImport':{applyRepertoire(s,type,p,{preserveAttendance:!isOwner&&!canEdit(accessFor(s,actor),'attendance')});break;}
 case 'conductorAdd':case 'conductorEdit':case 'conductorDelete':{
  const names=conductorNames(s),old=type==='conductorAdd'?null:canonicalConductorName(text(p.before,200)),oldKey=old&&titleKey(old);
  if(old&&!names.some(n=>titleKey(n)===oldKey))fail('Дирижёр уже изменён или удалён. Обновите список.',409);
  const name=type==='conductorDelete'?null:canonicalConductorName(text(p.name,200)),key=name&&titleKey(name);
  if(name&&(/[,;/]/.test(name)||(type==='conductorAdd'&&names.length>=500)))fail('Добавляйте одного дирижёра, не более 500 имён');
  if(name&&names.some(n=>titleKey(n)===key&&titleKey(n)!==oldKey))fail('Этот дирижёр уже есть в списке');
  s.conductors=names.filter(n=>titleKey(n)!==oldKey);if(name)s.conductors.push(name);
  s.removedConductors=(s.removedConductors||[]).filter(n=>titleKey(n)!==key);
  if(oldKey&&oldKey!==key&&!s.removedConductors.some(n=>titleKey(n)===oldKey))s.removedConductors.push(old);
  if(type==='conductorEdit')for(const meeting of s.repertoire?.meetings||[]){
   let changed=false;
   for(const item of meeting.items)for(const role of ['rehearsedBy','conductedBy']){
    const names=splitConductors(item[role]);
    if(names.some(n=>titleKey(n)===oldKey)){item[role]=[...new Map(names.map(n=>{const value=titleKey(n)===oldKey?name:n;return [titleKey(value),value]})).values()].join(', ');if(item[role].length>200)fail('Сократите имя: список дирижёров у произведения превысит 200 символов.');changed=true;}
   }
   if(changed)meeting.version=(meeting.version||0)+1;
  }
  break;
 }
 case 'settings':{s.name=text(p.name);s.lateEnabled=!!p.lateEnabled;if(p.timezone!==undefined){if(!validTimezone(p.timezone))fail('Неизвестный часовой пояс');s.timezone=p.timezone;}break;}
 case 'schedule':{
  const from=date(p.from),days=p.weekdays===undefined?[p.weekday]:p.weekdays;
  if(!Array.isArray(days)||days.length<1||days.length>2||days.some(d=>d===null||d===''||typeof d==='boolean'||!['number','string'].includes(typeof d)))fail('Выберите один или два дня спевок');
  const weekdays=days.map(Number);if(weekdays.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(weekdays).size!==weekdays.length)fail('Выберите разные дни недели');
  weekdays.sort((a,b)=>(a||7)-(b||7));
  if(from<today(s.timezone))fail('Расписание меняется с сегодняшнего дня или будущей даты');
  s.schedules=s.schedules.filter(x=>x.from<from);s.schedules.push({from,weekdays,time:time(p.time)});break;
 }
 case 'member':{
  const m={id:uuid(),name:text(p.name),voice:typeof p.voice==='string'?p.voice.trim().slice(0,40):'',history:[{from:date(p.from),status:'active',level:one(p.level||'main',['main','trial']),scope:p.level==='trial'?'rehearsals':'all',reason:''}]};s.members.push(m);break;
 }
 case 'memberEdit':{const m=memberFor(s,p.memberId);m.name=text(p.name);m.voice=String(p.voice||'').trim().slice(0,40);break;}
 case 'phase':{const m=memberFor(s,p.memberId),h={from:date(p.from),status:one(p.status,statusLabels),level:one(p.level,['main','trial']),scope:p.level==='trial'?'rehearsals':'all',reason:String(p.reason||'').trim().slice(0,300),recordedAt:new Date().toISOString()};m.history.push(h);m.history.sort((a,b)=>a.from.localeCompare(b.from));break;}
 case 'event':{const eventId=p.eventId===undefined?uuid():text(p.eventId,100);if(['__proto__','constructor','prototype'].includes(eventId)||eventId.startsWith('regular:')||s.events.some(e=>e.id===eventId))fail('Некорректный или занятый идентификатор встречи');s.events.push({id:eventId,date:date(p.date),time:time(p.time),kind:one(p.kind||'rehearsal',['rehearsal','service','concert']),title:eventTitle(text(p.title||'Спевка')),source:'extra',status:'planned',reason:''});break;}
 case 'eventStatus':{const e=eventFor(s,p.eventId);const status=one(p.status,['planned','held','cancelled']);if(status==='held'&&e.date>today(s.timezone))fail('Будущую спевку пока нельзя завершить');e.status=status;e.reason=status==='cancelled'?text(p.reason,300):'';break;}
 case 'eventDelete':{
  const stored=eventFor(s,p.eventId),event=calendar(s,stored.date,stored.date).find(e=>e.id===stored.id);
  if(!event)fail('Встреча удалена или недоступна. Откройте календарь заново.',409);
  const meeting=s.repertoire?.meetings.find(m=>m.id===event.repertoireId);
  if(meeting&&!isOwner&&!canEdit(accessFor(s,actor),'repertoire'))fail('У встречи есть репертуар. Для удаления нужно право редактирования репертуара.',403);
  if(p.before!==eventDeletionSnapshot(s,event))fail('Встреча или её отметки изменены на другом устройстве. Откройте встречу заново перед удалением.',409);
  if(meeting)applyRepertoire(s,'repertoireDelete',{meetingId:meeting.id,beforeVersion:meeting.version});
  else stored.deleted=true;
  break;
 }
 case 'marks':{
  const e=eventFor(s,p.eventId);if(e.status==='cancelled')fail('Спевка отменена. Сначала восстановите её.');if(e.date>today(s.timezone))fail('Отмечать посещаемость можно в день спевки или позже');
  if(!Array.isArray(p.changes)||!p.changes.length||p.changes.length>500)fail('Некорректный список отметок');const marks=s.marks[e.id]||{};
  for(const change of p.changes){const m=memberFor(s,change.memberId);if(phase(m,today(s.timezone))?.status!=='active')fail('Участник на паузе или выбыл. Верните его через «Состав» с датой возвращения.');if(!expected(m,e))fail('Участник не входит в состав на эту дату. Проверьте историю статусов.');const current=marks[m.id]||null;
   if(JSON.stringify(current)!==JSON.stringify(change.before??null))fail('Отметка уже изменена на другом устройстве. Обновите данные и повторите.',409);
   if(change.value===null){delete marks[m.id];continue;}
   const v=change.value;if(!Array.isArray(v))fail('Некорректная отметка');one(v[0],['present','absent']);
   const late=v[0]==='present'&&!!v[1];if(late&&!s.lateEnabled)fail('Учёт опозданий выключен');const minutes=v[2]===null||v[2]===undefined?null:Number(v[2]);if(minutes!==null&&(!Number.isInteger(minutes)||minutes<0||minutes>1440))fail('Укажите минуты от 0 до 1440');marks[m.id]=[v[0],late,late?minutes:null];
  }s.marks[e.id]=marks;break;
 }
 case 'share':{s.share={enabled:!!p.enabled,names:!!p.names,token:p.rotate?uuid()+uuid():s.share.token};break;}
 case 'invite':{if(p.enabled){const permissions=p.permissions??permissionsAt('view');if(!validPermissions(permissions))fail('Проверьте права разделов');s.invitePermissions={...permissions};s.inviteLabel=String(p.label||'').trim().slice(0,120);}s.invite=p.enabled?uuid()+uuid():null;break;}
 case 'editorAccess':{if(!s.editors.includes(p.userId))fail('Помощник не найден',404);if(!validPermissions(p.permissions))fail('Проверьте права разделов');s.editorPermissions={...s.editorPermissions,[p.userId]:{...p.permissions}};s.editorLabels={...s.editorLabels,[p.userId]:String(p.label||'').trim().slice(0,120)};break;}
 case 'revokeEditor':{s.editors=s.editors.filter(x=>x!==p.userId);if(s.editorPermissions)delete s.editorPermissions[p.userId];if(s.editorLabels)delete s.editorLabels[p.userId];break;}
 case 'import':{
  if(s.members.length||s.events.length||s.schedules.length||s.repertoire?.meetings.length||s.singing?.days.length||s.singing?.regents.length||s.singing?.pianists.length)fail('Импорт возможен только в пустой коллектив. Создайте отдельный хор.');const data=validateImport(p.data);s.members=data.members;s.events=data.events;s.marks=data.marks;if(data.repertoire)s.repertoire=data.repertoire;if(data.singing)s.singing=data.singing;if(data.conductors)s.conductors=data.conductors;if(data.removedConductors)s.removedConductors=data.removedConductors;break;
 }
 default:fail('Неизвестная операция');
 }
 s.applied=[...s.applied,id].slice(-1000);s.audit=[...(s.audit||[]),{at:new Date().toISOString(),actor,type}].slice(-500);
 if(new TextEncoder().encode(JSON.stringify(s)).length>1700000)fail('Достигнут размер архива коллектива. Экспортируйте данные и обратитесь к администратору.');return s;
}
const statKeys = ['present', 'absent', 'excused', 'unknown', 'late', 'minutes'];
const emptyCounts = () => Object.fromEntries(statKeys.map(k => [k, 0]));
const attendancePercent = r => r.present + r.absent ? Math.round(r.present / (r.present + r.absent) * 1000) / 10 : null;
export function statistics(s, from, to) {
 date(from); date(to); if (from > to) fail('Начало периода позже конца');
 const asOf=today(s.timezone);
 const selected = s.events.filter(e => !e.deleted && ['held', 'cancelled'].includes(e.status) && e.date >= from && e.date <= to)
  .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time) || a.id.localeCompare(b.id));
 const events = selected.map(e => ({id:e.id, date:e.date, time:e.time, title:eventTitle(e.title), kind:e.kind, status:e.status,
  historical:e.source === 'import', ...emptyCounts(), total:0, expectedTotal:0}));
 const rows = s.members.map(m => {
  const history=[...m.history].sort((a,b)=>a.from.localeCompare(b.from));
  const membershipHistory=history.filter(h=>h.from<=to).map((h,index)=>({from:h.from,status:h.status,level:h.level,inferred:!!h.inferred,previousStatus:index?history[index-1].status:null}));
  const r = {id:m.id, name:m.name, voice:m.voice, membershipHistory, ...emptyCounts(), attendance:[]};
  for (let i = 0; i < selected.length; i++) {
   const e = selected[i], summary = events[i];
   if (e.status === 'cancelled') { r.attendance.push({status:'cancelled'}); continue; }
   if (!expected(m, e)) { const p=phase(m,e.date);r.attendance.push({status:'excluded',membershipStatus:p?.status==='active'?'trial':p?.status||'notJoined',membershipFrom:p?.from,recorded:s.marks[e.id]?.[m.id]||null}); continue; }
   summary.expectedTotal++;
   const mark = s.marks[e.id]?.[m.id], status = mark?.[0] || 'unknown';
   r.attendance.push({status, late:status === 'present' && !!mark?.[1], minutes:status === 'present' ? mark?.[2] ?? null : null});
   r[status]++; summary[status]++;
   if (status === 'present' && mark[1]) { r.late++; summary.late++; r.minutes += mark[2] || 0; summary.minutes += mark[2] || 0; }
  }
  // Keep complete rows for history and totals; omit empty former members only in the matrix.
  const hideFromTable=phase(m,asOf)?.status==='left'&&r.present+r.absent+r.excused===0;
  return {...r, hideFromTable, percent:attendancePercent(r)};
 }).filter(r => r.present + r.absent + r.excused + r.unknown > 0 ||
  r.membershipHistory.some((h,i,all)=>['paused','left'].includes(h.status)&&(all[i+1]?.from||'9999-12-31')>from));
 for (const e of events) {
  // Historical blank cells cannot establish membership; match the sheet's marked roster.
  e.total = e.historical ? e.present + e.absent + e.excused : e.expectedTotal;
  e.percent = attendancePercent(e);
 }
 const totals = rows.reduce((a, r) => { for (const k of statKeys) a[k] += r[k]; return a; }, emptyCounts());
 const held = events.filter(e => e.status === 'held').length;
 return {from, to, held, cancelled:events.length - held, events, rows, ...totals,
  participants:rows.filter(r => r.present + r.absent + r.excused > 0).length,
  averagePresent:held ? Math.round(totals.present / held * 10) / 10 : null,
  percent:attendancePercent(totals)};
}
// Explicit projection: public reports never contain internal IDs, membership history or private notes.
export function publicReport(s, from, to) {
 const stats = statistics(s, from, to);
 return {name:s.name, names:s.share.names, lateEnabled:s.lateEnabled, today:today(s.timezone), availableFrom:s.events.reduce((a,e)=>e.date<a?e.date:a,today(s.timezone)), stats:{...stats,analytics:choirAnalytics(s,stats,{names:s.share.names,repertoire:false}),
  events:stats.events.map(({id, ...e}, i) => ({...e, id:'event-' + i})),
  rows:s.share.names ? stats.rows.filter(r=>r.present+r.absent+r.excused+r.unknown>0).map(({id,membershipHistory,...r}) => ({...r,attendance:r.attendance.map(({membershipStatus,membershipFrom,recorded,...cell})=>cell)})) : []}};
}

export function validateImport(d){
 if(!d||d.format!=='choir-import-v1'||!Array.isArray(d.members)||!Array.isArray(d.events)||!d.marks||typeof d.marks!=='object')fail('Нужен файл импорта choir-import-v1');if(d.members.length>500||d.events.length>1500)fail('Слишком большой импорт');const ids=new Set(),events=new Set();
 for(const m of d.members){text(m.id,100);if(ids.has(m.id)||['__proto__','constructor','prototype'].includes(m.id))fail('Повторный идентификатор участника');ids.add(m.id);text(m.name);if(!Array.isArray(m.history)||!m.history.length)fail('Нет истории участия');m.voice=String(m.voice||'').slice(0,40);for(const h of m.history){date(h.from);one(h.status,statusLabels);one(h.level,['main','trial']);h.scope=h.level==='trial'?'rehearsals':'all';}}
 for(const e of d.events){text(e.id,100);if(events.has(e.id)||['__proto__','constructor','prototype'].includes(e.id))fail('Повторный идентификатор события');events.add(e.id);date(e.date);time(e.time);one(e.kind,['rehearsal','service','concert']);one(e.status,['held','cancelled','planned']);e.title=text(e.title);if(e.status==='cancelled')text(e.reason,300);}
 for(const [eid,marks]of Object.entries(d.marks)){if(!events.has(eid)||!marks||typeof marks!=='object')fail('Отметки неизвестного события');for(const [mid,v]of Object.entries(marks)){if(!ids.has(mid)||!Array.isArray(v))fail('Отметки неизвестного участника');one(v[0],['present','absent','excused']);if(typeof v[1]!=='boolean'||(v[2]!==null&&(!Number.isInteger(v[2])||v[2]<0||v[2]>1440)))fail('Некорректное опоздание');}}
 let repertoire;if(d.repertoire){if(d.repertoire.titles!==undefined&&(!Array.isArray(d.repertoire.titles)||d.repertoire.titles.length>10000))fail('Некорректный список названий');const result=validateRepertoireImport({format:'choir-repertoire-v1',sourceId:'archive',meetings:d.repertoire.meetings});repertoire={meetings:result.meetings.map(m=>({...m,version:1})),imports:Array.isArray(d.repertoire.imports)?d.repertoire.imports.map(v=>text(v,100)):[]};repertoire.titles=songTitles({...repertoire,titles:d.repertoire.titles||[]});}
 for(const key of ['conductors','removedConductors'])if(d[key]!==undefined&&(!Array.isArray(d[key])||d[key].length>(key==='conductors'?500:10000)))fail('Некорректный список дирижёров');
 return {...(d.singing?{singing:validateSinging(d.singing)}:{}),...(d.removedConductors?{removedConductors:d.removedConductors.map(n=>text(n,200))}:{}),...(d.conductors?{conductors:d.conductors.map(n=>text(n,200))}:{}),members:d.members,events:d.events,marks:d.marks,...(repertoire?{repertoire}:{})};
}
