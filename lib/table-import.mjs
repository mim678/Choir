import {tr,translated,tr as translate} from './i18n.mjs';
import {defaultEventTitle} from './meeting-links.mjs';
import {collectiveType} from './collective-type.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {date,text,today,expected,calendar} from './domain.mjs';
import {songIdentity,validateMeeting,songTitles,calendarSongTitles} from './repertoire.mjs';
import {singingSong,singingKey,singingServiceId} from './common-singing.mjs';
export const IMPORT_CATEGORIES=['attendance','repertoire','singing','members'];
const importLabelSources={attendance:'Посещаемость',repertoire:'Исполненный репертуар',singing:'Общее пение',members:'Состав хористов'};
export const IMPORT_LABELS=translated(importLabelSources);
const key=v=>String(v||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('ru').replace(/ё/g,'е');
const optional=(v,max)=>v===''?'':text(v,max);
const enumValue=(v,choices)=>{if(!choices.includes(v))throw Error(tr("Неоднозначное значение: ")+String(v).slice(0,100));return v};
const time=v=>{if(v!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw Error(tr("Уточните время встречи."));return v};
const hash=v=>createHash('sha256').update(v).digest('hex');
export function importSources(files){const sources=new Map();for(const file of files)for(const sheet of file.parsed.sheets)for(const cell of sheet.cells)sources.set(`${file.id}/${sheet.index}/${cell.cell}`,{...cell,file: file.name,sheet:sheet.name,hash:file.hash,index:sheet.index});return sources;}
export function sourceLabel(ref,sources){const c=sources.get(ref);return c?`${c.file} · ${c.sheet} · ${c.cell}`:String(ref||tr("Таблица")).slice(0,300);}
export function importContext(state,categories,language='ru'){
 const type=collectiveType(state);
 const context={name:state.name,today:today(state.timezone),timezone:state.timezone,
 members:categories.some(c=>['members','attendance'].includes(c))?state.members.map(m=>({name:m.name,voice:m.voice,history:m.history})):[],
 events:categories.includes('attendance')?state.events.map(({date,time,kind,title,status,deleted})=>({date,time,kind,title,status,deleted})):[],
 repertoire:categories.includes('repertoire')?(state.repertoire?.meetings||[]).map(m=>({date:m.date,kind:m.kind,time:m.time||'',label:m.label,titles:m.items.map(i=>i.title)})):[],
 singing:categories.includes('singing')?(state.singing?.days||[]).filter(d=>!d.deleted).map(d=>({date:d.date,label:d.importLabel||'',values:d.items.map(i=>i.value)})):[]};
 if(type!=='choir'&&type!=='orchestra'){
  const label=source=>translate(source,[],language,type);
  context.terminology={collectiveType:type,members:label(importLabelSources.members),rehearsal:label('Спевка'),repertoire:label(importLabelSources.repertoire)};
 }
 return context;
}

// The model supplies a proposal. Only this deterministic additive reducer can change choir data.
// Source receipts are persisted atomically with choir changes by the queue service.
export function applyTablePlan(original,plan,{categories,files,receipts=new Set(),actor,jobId,userText='',language='ru'}){
 const presentation=collectiveType(original);
 // Existing orchestra imports retain the same generated titles as their history.
 const tr=(source,params=[])=>translate(source,params,language,presentation==='orchestra'?'choir':presentation);
 if(!plan||typeof plan.summary!=='string'||plan.summary.length>12000||!Array.isArray(plan.questions)||plan.questions.length>500)throw Error(tr("Некорректный ответ агента"));
 let total=0;for(const type of IMPORT_CATEGORIES){if(!Array.isArray(plan[type]))throw Error(tr("Ответ агента не содержит раздел ")+type);total+=plan[type].length;}if(total>10000)throw Error(tr("Слишком много записей в одном ответе"));
 const s=structuredClone(original),sources=importSources(files),newReceipts=[],counts=Object.fromEntries(IMPORT_CATEGORIES.map(t=>[t,0]));
 const questions=[],seenQuestions=new Set(),notes=[];let skipped=0;
 const ask=(source,message)=>{const q=`${sourceLabel(source,sources)}: ${tr(message)}`;if(!seenQuestions.has(q)){seenQuestions.add(q);questions.push(q)}};
 for(const q of plan.questions){if(typeof q?.question!=='string'||!q.question.trim()||q.question.length>4000)throw Error(tr("Некорректный вопрос агента"));ask(q.source,q.question);}
 function group(items,r,kind){
  const onDate=items.filter(x=>x.date===r.date&&(!kind||x.kind===r.kind));
  let matches=onDate;
  if(r.time)matches=matches.filter(x=>(x.time||'')===r.time);
  if(r.label)matches=matches.filter(x=>key(x.label||x.importLabel||x.title)===key(r.label));
  if(matches.length>1)throw Error(tr("В этот день несколько встреч. Укажите время или название конкретной встречи."));
  if(matches.length===0&&onDate.length){
   if(!r.time&&!r.label)throw Error(tr("Уточните встречу в этот день."));
   // Missing metadata on an existing meeting does not prove that a second one existed.
   if(onDate.some(x=>(r.time&&!x.time)||(r.label&&!x.label&&!x.importLabel&&!x.title)))throw Error(tr("Есть встреча на эту дату без времени или названия. Это та же встреча или отдельная? Уточните в таблице/кабинете."));
  }
  return matches[0];
 }
 for(const type of ['members','attendance','repertoire','singing'])for(const r of plan[type]){
  if(!r||typeof r!=='object')throw Error(tr("Некорректная строка агента"));
  try{
   if(!categories.includes(type))throw Error(tr("Раздел «{0}» не выбран для импорта.",[tr(importLabelSources[type])]));
   const src=sources.get(r.source);if(!src)throw Error(tr("Агент не указал существующую ячейку-источник. Строка не добавлена."));
   const d=type==='members'?r.from:r.date;date(d);if(d<'1900-01-01'||d>today(s.timezone))throw Error(tr("Нужна фактическая дата в прошлом или сегодня, включая год."));
   if(src.formula&&/\b(TODAY|NOW|СЕГОДНЯ|ТДАТА)\s*\(/i.test(String(src.value))&&!userText.includes(d)&&!userText.includes(d.slice(8)+'.'+d.slice(5,7)+'.'+d.slice(0,4)))throw Error(tr("Формула меняет дату каждый день. Напишите фактическую дату исполнения в формате ДД.ММ.ГГГГ."));
   const subject=type==='repertoire'?songIdentity(String(r.title||'')):type==='singing'?singingSong(String(r.value||'')).key:key(r.name)+'|'+key(r.voice);
   const receipt=hash([type,src.hash,src.index,src.cell,type==='members'?'':d,type==='members'?'':r.time||'',type==='members'?'':key(r.label),subject].join('|'));
   if(receipts.has(receipt)){skipped++;continue;}
   let added=false;
   if(type==='members'){
    const name=text(r.name,120),voice=optional(r.voice,40);enumValue(r.status,['active','paused','left']);enumValue(r.level,['main','trial']);
    const matches=s.members.filter(m=>key(m.name)===key(name));
    if(matches.length>1||matches.length===1&&voice&&matches[0].voice&&key(matches[0].voice)!==key(voice))throw Error(tr("Имя совпадает с существующим хористом, но партия или личность неоднозначна. Уточните полное имя."));
    if(matches.length){
     const existing=matches[0],first=[...existing.history].sort((a,b)=>a.from.localeCompare(b.from))[0];
     if(first&&d<first.from){existing.history.unshift({from:d,status:r.status,level:r.level,scope:r.level==='trial'?'rehearsals':'all',reason:tr("Ранняя история из таблицы"),...(r.inferred?{inferred:true}:{})});notes.push(tr("Дополнена ранняя история участия: {0}, с {1}. Последующие статусы сохранены.",[name,d]));added=true;}
     else {const at=[...existing.history].filter(h=>h.from<=d).sort((a,b)=>a.from.localeCompare(b.from)).at(-1);if(at&&(at.status!==r.status||at.level!==r.level))throw Error(tr("У «{0}» на эту дату уже записан другой статус участия. Проверьте историю состава вручную.",[name]));}
    }
    if(!matches.length){if(s.members.length>=500)throw Error(tr("Достигнут лимит 500 хористов."));s.members.push({id:randomUUID(),name,voice,history:[{from:d,status:r.status,level:r.level,scope:r.level==='trial'?'rehearsals':'all',reason:tr("Импорт таблицы"),...(r.inferred?{inferred:true}:{})}]});added=true;}
   }else if(type==='attendance'){
    const name=text(r.name,120),voice=optional(r.voice,40);enumValue(r.kind,['rehearsal','service','concert']);time(r.time);optional(r.label,120);enumValue(r.status,['present','absent','excused']);
    if(!Number.isInteger(r.lateMinutes)||r.lateMinutes< -1||r.lateMinutes>1440||typeof r.late!=='boolean')throw Error(tr("Уточните отметку опоздания."));
    if(r.late&&!s.lateEnabled)throw Error(tr("В таблице есть опоздание. Включите учёт опозданий в настройках и ответьте, что можно продолжить."));
    const matches=s.members.filter(m=>key(m.name)===key(name)&&(!voice||key(m.voice)===key(voice)));
    if(matches.length!==1)throw Error(matches.length?tr("Есть однофамильцы. Уточните имя и партию."):tr("Хорист «{0}» не найден. Добавьте его в состав с датой начала участия, затем ответьте здесь.",[name]));
    const member=matches[0];if(!expected(member,{date:d,kind:r.kind}))throw Error(tr("«{0}» не входит в состав на эту дату. Уточните историю участия в разделе «Состав», затем ответьте здесь.",[name]));
    const candidates=calendar(s,d,d);let event=group(candidates,r,true);
    const deleted=s.events.filter(e=>e.deleted&&e.date===d&&e.kind===r.kind&&(!r.time||e.time===r.time));
    if(!event&&deleted.length)throw Error(tr("Встреча была удалена. Импорт не восстанавливает удалённые встречи автоматически."));
    if(event?.status==='cancelled')throw Error(tr("Встреча отменена. Уточните её статус в календаре."));
    const value=[r.status,r.status==='present'&&r.late,r.status==='present'&&r.late&&r.lateMinutes>=0?r.lateMinutes:null];
    const old=event&&s.marks[event.id]?.[member.id];
    if(old){if(JSON.stringify(old)!==JSON.stringify(value))throw Error(tr("У «{0}» уже стоит другая отметка на {1}. Существующая отметка сохранена; исправьте её вручную, если нужно.",[name,d]));}
    else{
     if(!event){
      if(s.events.length>=10000)throw Error(tr("Достигнут лимит встреч."));
      const systemTitle=defaultEventTitle(r.kind);
      event={id:randomUUID(),date:d,time:r.time,kind:r.kind,title:r.label||tr(systemTitle),source:'import',status:'held',reason:''};
      if(!r.label&&presentation!=='choir'&&presentation!=='orchestra')event.systemTitle=systemTitle;
     }
     const stored=s.events.find(e=>e.id===event.id);if(stored){stored.status='held';}else{s.events.push({...event,status:'held'});}
     s.marks[event.id]||={};s.marks[event.id][member.id]=value;added=true;
    }
   }else if(type==='repertoire'){
    enumValue(r.kind,['service','rehearsal']);time(r.time);optional(r.label,120);
    const item={id:randomUUID(),title:text(r.title,500),rehearsedBy:optional(r.rehearsedBy,200),conductedBy:optional(r.conductedBy,200)};
    const rep=s.repertoire||{meetings:[],imports:[],titles:[]};const existing=group(rep.meetings,r,true);
    const duplicate=existing?.items.find(i=>songIdentity(i.title)===songIdentity(item.title));
    if(duplicate){if((item.rehearsedBy&&key(duplicate.rehearsedBy)!==key(item.rehearsedBy))||(item.conductedBy&&key(duplicate.conductedBy)!==key(item.conductedBy)))throw Error(tr("Произведение уже записано на эту дату с другими данными дирижёра. Существующая запись сохранена."));}
    else{
     const meeting=existing?{...existing,items:[...existing.items,item]}:{id:randomUUID(),date:d,kind:r.kind,...(r.time?{time:r.time}:{}),label:r.label,participation:'yes',notes:'',items:[item]};
     validateMeeting(meeting);if(!existing&&rep.meetings.length>=10000)throw Error(tr("Достигнут лимит встреч репертуара."));
     songTitles({meetings:existing?rep.meetings.map(m=>m===existing?meeting:m):[...rep.meetings,meeting]});
     if(existing){Object.assign(existing,{items:meeting.items,version:(existing.version||0)+1,participation:'yes'});}else{rep.meetings.push({...meeting,version:1});}
     s.repertoire=rep;added=true;
    }
   }else{
    optional(r.label,120);const value=text(r.value,500),song=singingSong(value),regent=optional(r.regent,200),pianist=optional(r.pianist,200);
    if(song.number&&!song.title)throw Error(tr("Номер песни не найден в первом томе. Укажите полное название и сборник."));
    const singing=s.singing||{days:[],regents:[],pianists:[],settingsVersion:0};
    const day=group(singing.days.filter(d=>!d.deleted),{...r,time:''},false);
    if(!day&&singing.days.some(x=>x.deleted&&x.date===d))throw Error(tr("Служение общего пения было удалено. Автоматическое восстановление отключено."));
    const duplicate=day?.items.find(i=>singingSong(i.value).key===song.key);
    if(duplicate){if(regent&&key(day.regent??duplicate.regent)!==key(regent)||pianist&&key(day.pianist??duplicate.pianist)!==key(pianist))throw Error(tr("Песня уже есть, но регент или пианист отличается. Сохранена существующая запись."));}
    else{
     if(day&&((regent&&day.regent&&key(day.regent)!==key(regent))||(pianist&&day.pianist&&key(day.pianist)!==key(pianist))))throw Error(tr("На это служение уже указан другой регент или пианист. Уточните, было ли второе служение."));
     if((day?.items.length||0)>=100)throw Error(tr("Не более 100 песен на служение."));if(!day&&singing.days.length>=10000)throw Error(tr("Достигнут лимит служений."));
     for(const [name,role]of [[regent,'regents'],[pianist,'pianists']])if(name&&!singing[role].some(n=>singingKey(n)===singingKey(name))&&singing[role].length>=500)throw Error(tr("Достигнут лимит имён общего пения."));
     const item={id:randomUUID(),value:song.value,regent,pianist};
     if(day){day.items.push(item);day.version=(day.version||0)+1;}else{singing.days.push({id:randomUUID(),date:d,importLabel:r.label,items:[item],version:1});}
     for(const [name,role]of [[regent,'regents'],[pianist,'pianists']])if(name&&!singing[role].some(n=>singingKey(n)===singingKey(name))){singing[role].push(name);singing.settingsVersion=(singing.settingsVersion||0)+1;}
     s.singing=singing;added=true;
    }
   }
   receipts.add(receipt);newReceipts.push(receipt);if(added)counts[type]++;else skipped++;
  }catch(e){ask(r.source,e.message);}
 }
 if(counts.repertoire)s.repertoire.titles=calendarSongTitles(s);
 const changed=Object.values(counts).some(Boolean);
 if(changed)s.audit=[...(s.audit||[]),{at:new Date().toISOString(),actor,type:'tableImport',jobId,counts}].slice(-500);
 if(Buffer.byteLength(JSON.stringify(s))>1700000)throw Error(tr("Достигнут размер архива хора. Данные этого ответа не записаны."));
 const details=Object.entries(counts).filter(([,n])=>n).map(([k,n])=>`${tr(importLabelSources[k])}: ${n}`).join('; ');
 const report=[details?tr("Добавлено: ")+details+'.':tr("Новых записей не добавлено."),skipped?tr("Уже существующие записи и повторы пропущены: {0}.",[skipped]):'',plan.summary.trim(),notes.join('\n'),questions.length?tr("Нужно уточнить:\n")+questions.map((q,i)=>`${i+1}. ${q}`).join('\n\n'):tr("Импорт завершён. Проверьте результат в выбранных разделах.")].filter(Boolean).join('\n\n');
 return {state:s,counts,skipped,questions,report,receipts:newReceipts,changed};
}
