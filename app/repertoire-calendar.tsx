import {tr,translated,uiLocale,voiceLabel,eventLabel,getCollectiveType} from '@/lib/i18n.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Plus} from 'lucide-react';

import {scrollBehavior,useViewTransition} from './view-motion';
import {RepertoireReports} from './repertoire-reports';
import {calendarMeetings,defaultEventTitle} from '@/lib/meeting-links.mjs';
import {conductorNames} from '@/lib/repertoire-statistics.mjs';
import {EventAddMenu} from './event-add-menu';
import {SongTitleInput} from './song-title-input';
import {suggestionTitles,songTitles} from '@/lib/repertoire.mjs';
import {catalogTitles} from '@/lib/song-catalog.mjs';
import {repertoireMonth,repertoirePeriod} from '@/lib/repertoire-calendar.mjs';
import {formatSongTitle} from '@/lib/song-title-format.mjs';
import {calendarStatusLabels,calendarStatusSymbols} from './rehearsal-calendar';

import type {EditorScope} from './editor-draft';
import {useRepertoireAutosave,type Piece,type Meeting} from './repertoire-autosave';
type Repertoire={meetings:Meeting[];imports:string[];titles?:string[]};
const kindName=translated({service:'Собрание',rehearsal:'Спевка'});
const months=translated(['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']);
const weekdays=translated(['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота']);
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const format=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});
const blank=(date:string,kind:Meeting['kind']):Meeting=>({id:uid(),date,kind,label:'',participation:'unknown',notes:'',items:[]});

export function RepertoireCalendar({editorScope,readOnly=false,manageEvents=true,today,state,personalTitles=[],busy,error,command,onDirtyChange }:{editorScope?:EditorScope;readOnly?:boolean;manageEvents?:boolean;onDirtyChange:(dirty:boolean)=>void;today:string;personalTitles?:string[];state:{repertoire?:Repertoire;conductors?:string[];events:any[];schedules:any[]};busy:boolean;error:string;command:(type:string,payload:any)=>Promise<boolean>}) {
 const repertoire=state.repertoire;
 const [view,setView]=useState('calendar'),[adding,setAdding]=useState<{kind:Meeting['kind'];date:string;error?:string}|null>(null);
 const [month,setMonth]=useState(today.slice(0,7)),[selected,setSelected]=useState('');
 const viewMotion=useViewTransition<HTMLDivElement>(view),calendarMotion=useViewTransition<HTMLDivElement>(month);
 const [mobile,setMobile]=useState(false);
 useEffect(()=>{const query=window.matchMedia('(max-width: 760px)'),update=()=>setMobile(query.matches);update();query.addEventListener('change',update);return()=>query.removeEventListener('change',update)},[]);
 const {draft,current,dirty,saving,failed,deleting,deleteFailed,replace,edit:editDraft,flush,remove:deleteMeeting}=useRepertoireAutosave(command,busy,onDirtyChange,editorScope,
  value=>state.repertoire?.meetings.find(m=>m.id===value.id&&m.version===value.version)||null,
  value=>{setSelected(value.date);setMonth(value.date.slice(0,7))});
 const [remove,setRemove]=useState(false),[opening,setOpening]=useState(false),navigating=useRef(false);
 const editor=useRef<HTMLElement>(null);
 const [pickerOpen,setPickerOpen]=useState(false),[pickerYear,setPickerYear]=useState(Number(today.slice(0,4)));
 const picker=useRef<HTMLDivElement>(null),monthButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  if(!pickerOpen)return;
  picker.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  const outside=(e:PointerEvent)=>{if(!picker.current?.contains(e.target as Node))setPickerOpen(false)};
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){setPickerOpen(false);monthButton.current?.focus()}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)};
 },[pickerOpen]);

 const [year,number]=month.split('-').map(Number);
 const period=useMemo(()=>repertoirePeriod(state,month),[state,month]);
 const monthColumns=useMemo(()=>period.months.slice(0,mobile?1:2).map((m:string)=>repertoireMonth(state,m,period.dates)),[state,period,mobile]);
 const events:any[]=period.events;
 const meetings:Meeting[]=useMemo(()=>calendarMeetings(state,events),[state,events]);
 const onDate=meetings.filter(m=>m.date===selected);
 const conductors=useMemo(()=>conductorNames(state),[state]);
 const titles=useMemo(()=>suggestionTitles([...songTitles(repertoire),...personalTitles].map(formatSongTitle),catalogTitles),[personalTitles,repertoire]);
 const latestMeetings=useRef(meetings);latestMeetings.current=meetings;
 // A conflict choice or a merge on another device can change a clean editor.
 // Preserve empty input rows while the saved fields still match the draft.
 useEffect(()=>{
  if(!editorScope||dirty||saving||!draft||draft.version===undefined)return;
  const saved=meetings.find(m=>m.id===draft.id);
  if(!saved){replace(null);return;}
  const fields=(m:Meeting)=>[m.notes,m.label,m.participation,m.items.filter(i=>i.title.trim())
   .map(i=>[i.id,formatSongTitle(i.title),i.conductedBy.trim(),i.rehearsedBy.trim()])];
  if(JSON.stringify(fields(draft))!==JSON.stringify(fields(saved)))replace(structuredClone(saved));
  else if(saved.version!==draft.version)replace({...draft,version:saved.version});
 },[meetings,draft,dirty,saving]);
 async function guard(action:()=>void){
  if(navigating.current||deleting)return;
  navigating.current=true;setOpening(true);
  try{if(await flush())action()}finally{navigating.current=false;setOpening(false)}
 }
 function open(m:Meeting|null,date=selected){
  if(m){
   m=latestMeetings.current.find(x=>x.id===m!.id)||m;
   if(current.current?.id===m.id&&(current.current.version||0)>=(m.version||0))m=current.current;
  }
  setSelected(date);replace(m?{...structuredClone(m),items:m.items.map(i=>({...i,title:formatSongTitle(i.title)}))}:null);setRemove(false);
 }
 function scrollToEditor(){requestAnimationFrame(()=>editor.current?.scrollIntoView({behavior:scrollBehavior(),block:'start'}))}
 function select(date:string){guard(()=>{open(meetings.find(m=>m.date===date)||null,date);scrollToEditor()})}
 function changeMonth(next:string){setPickerOpen(false);guard(()=>{setMonth(next);open(null,'')})}
 function move(delta:number){const d=new Date(month+'-15T12:00:00');d.setMonth(d.getMonth()+delta);changeMonth(d.toLocaleDateString('en-CA').slice(0,7))}
 function edit(p:Partial<Meeting>){if(!readOnly&&current.current)editDraft({...current.current,...p})}
 function item(index:number,p:Partial<Piece>){if(current.current)edit({items:current.current.items.map((x,i)=>i===index?{...x,...p}:x)})}
 function dayButton(date:string){
  const list=meetings.filter(m=>m.date===date),kinds=Array.from(new Set(list.map(m=>m.kind)));
  const sunday=new Date(date+'T12:00:00').getDay()===0;
  return <button type="button" className={'repertoire-day'+(sunday?' is-sunday':'')+(date===today?' is-today':'')+(date===selected?' selected':'')} data-date={date} aria-label={format(date)+(kinds.length?', '+kinds.map(k=>kindName[k]).join(', '):'')} aria-current={date===today?'date':undefined} aria-pressed={date===selected} onClick={()=>select(date)}>
   <span className="repertoire-day-heading"><span className="calendar-number">{Number(date.slice(-2))}</span><span className="repertoire-weekday">{[tr("Вс"),tr("Пн"),tr("Вт"),tr("Ср"),tr("Чт"),tr("Пт"),tr("Сб")][new Date(date+'T12:00:00').getDay()]}</span></span>
   <span className="repertoire-day-marks">{events.filter(e=>e.date===date).map(e=><span key={e.id} className={'repertoire-mark '+e.status} role="img" aria-label={`${e.time}, ${eventLabel(e)} — ${calendarStatusLabels[e.status]}`}>{calendarStatusSymbols[e.status]}</span>)}</span>
   <span className="repertoire-day-pieces">{list.map(m=><span key={m.id} className={'calendar-repertoire-meeting '+m.kind}>
    {(list.length>1||m.eventStatus==='cancelled')&&<span className="calendar-repertoire-kind">{kindName[m.kind]}{m.eventStatus==='cancelled'?tr(" · Отменена"):''}</span>}
    {m.items.map(i=><span className="calendar-repertoire-piece" key={i.id}>{formatSongTitle(i.title)}{(m.kind==='service'?(i.conductedBy||i.rehearsedBy):i.rehearsedBy)&&<small> ({m.kind==='service'?(i.conductedBy||i.rehearsedBy):i.rehearsedBy})</small>}</span>)}
    {m.notes&&<span className="calendar-repertoire-note">{m.notes}</span>}
   </span>)}</span>
  </button>;
 }
 return <div ref={viewMotion} className="repertoire">
  <div className="page-title"><h1>{view==='calendar'?tr("Исполняемый репертуар"):view==='stats'?tr("Статистика репертуара"):tr("Общий репертуар")}</h1>{view!=='calendar'&&<button onClick={()=>setView('calendar')}>{tr("К календарю")}</button>}</div>
  {readOnly&&<p className="hint">{tr("Только просмотр репертуара")}</p>}
  {!readOnly&&!manageEvents&&<p className="hint">{tr("Можно добавлять и редактировать репертуар. Удаление записи репертуара сохраняет посещаемость и её отметки.")}</p>}
  <nav className="repertoire-tabs" aria-label={tr("Разделы репертуара")}>{[['calendar',tr("Исполняемый репертуар")],['stats',tr("Статистика")],['catalog',tr("Общий репертуар")]].map(([key,label])=><button key={key} aria-pressed={view===key} onClick={()=>guard(()=>{setView(key);open(null,'')})}>{label}</button>)}</nav>
  {view==='calendar'?<>
  <div className="calendar-toolbar">
   <div className="month-picker"><button className="icon-button" aria-label={tr("Предыдущий месяц")} onClick={()=>move(-1)}><ChevronLeft size={19}/></button><div className="repertoire-month-control" ref={picker}>
    <h2><button ref={monthButton} className="repertoire-month-title" aria-label={tr("Выбрать месяц")} aria-expanded={pickerOpen} aria-controls="repertoire-months" onClick={()=>{setPickerYear(year);setPickerOpen(!pickerOpen)}}>{mobile?`${months[number-1]} ${year}`:<>{months[number-1]}{month.slice(0,4)!==period.months[1].slice(0,4)?' '+year:''} — {months[Number(period.months[1].slice(5,7))-1]} {period.months[1].slice(0,4)}</>}</button></h2>
    {pickerOpen&&<section id="repertoire-months" className="repertoire-month-popover" aria-label={tr("Выбор месяца")}>
     <div className="repertoire-year"><button className="icon-button" aria-label={tr("Предыдущий год")} disabled={pickerYear<=1900} onClick={()=>setPickerYear(y=>y-1)}><ChevronLeft size={19}/></button><strong aria-live="polite">{pickerYear}</strong><button className="icon-button" aria-label={tr("Следующий год")} disabled={pickerYear>=2200} onClick={()=>setPickerYear(y=>y+1)}><ChevronRight size={19}/></button></div>
     <div className="repertoire-month-grid">{months.map((name,i)=><button key={name} aria-pressed={pickerYear===year&&i+1===number} onClick={()=>{changeMonth(pickerYear+'-'+String(i+1).padStart(2,'0'));monthButton.current?.focus()}}>{name}</button>)}</div>
    </section>}
   </div><button className="icon-button" aria-label={tr("Следующий месяц")} onClick={()=>move(1)}><ChevronRight size={19}/></button></div>
   <div className="repertoire-add-buttons"><button disabled={busy||readOnly} onClick={()=>guard(()=>setAdding({kind:'rehearsal',date:today}))}><Plus size={16}/>{tr("Добавить спевку")}</button><button disabled={busy||readOnly} onClick={()=>guard(()=>setAdding({kind:'service',date:today}))}><Plus size={16}/>{tr("Добавить собрание")}</button></div>
   <button className="text-button" onClick={()=>changeMonth(today.slice(0,7))}>{tr("Текущий месяц")}</button>
  </div>
  <section className="repertoire-quarter panel" aria-label={tr("Календарь исполняемого репертуара")}>
   <div ref={calendarMotion} className="repertoire-quarter-grid">{monthColumns.map(({month:m,weekdays:days,rows})=><section className="repertoire-month-column" key={m} aria-labelledby={'repertoire-month-'+m}>
    <h3 id={'repertoire-month-'+m} className="repertoire-month-heading">{months[Number(m.slice(5,7))-1]} {m.slice(0,4)}</h3>
    <div className="repertoire-month-days" style={{'--repertoire-days':days.length} as React.CSSProperties}>
     {days.map((day:number)=><div key={day} className={'repertoire-column-heading'+(day===0?' is-sunday':'')} data-weekday={day}>{weekdays[day]}</div>)}
     {rows.map((row:any,index:number)=>row.extra?<div className="repertoire-extra-date" key={row.extra}>{dayButton(row.extra)}</div>:<React.Fragment key={index}>
      {row.dates.map((date:string|null,column:number)=>date?<React.Fragment key={date}>{dayButton(date)}</React.Fragment>:<div className="repertoire-empty-day" aria-hidden="true" key={'empty-'+column}/>)}</React.Fragment>)}
    </div>
   </section>)}</div>
  </section>
  {!!selected&&<section ref={editor} className="panel repertoire-editor" aria-label={tr("Репертуар на дату")}>
   <div className="repertoire-editor-heading"><h2>{format(selected)}</h2><EventAddMenu disabled={busy||readOnly} onSelect={kind=>guard(()=>setAdding({kind,date:selected}))}/></div>
   {(onDate.length>1||onDate.length>0&&!draft)&&<div className="repertoire-meetings" role="group" aria-label={tr("Встречи на дату")}>{onDate.map((m,i)=><button key={m.id} aria-pressed={draft?.id===m.id} onClick={()=>guard(()=>open(m))}>{kindName[m.kind]}{onDate.filter(x=>x.kind===m.kind).length>1?' '+(i+1):''}<small>{m.items.length} {tr(" произв.")}</small></button>)}</div>}
   {draft?.eventStatus==='cancelled'&&<p className="hint">{tr("Отменена")}{draft.eventReason?': '+draft.eventReason:''}{tr(". Произведения не учитываются в статистике.")}</p>}
   {!draft?<p className="muted">{onDate.length?tr("Выберите встречу, чтобы посмотреть или изменить произведения."):tr("Нажмите +, чтобы добавить встречу.")}</p>:<form onSubmit={e=>{e.preventDefault();void flush()}} onBlur={e=>{if(!failed&&(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement))void flush()}}>
    <fieldset disabled={readOnly||opening||deleting} className="repertoire-fields">
    <div className="repertoire-table-scroll"><table className="repertoire-table"><thead><tr><th>{tr("Произведение")}</th><th>{tr("Дирижер")}</th></tr></thead><tbody>{draft.items.map((p,index)=><tr key={p.id}><td><SongTitleInput label={tr("Произведение ")+(index+1)} value={p.title} titles={titles} multiline={mobile} onChange={title=>item(index,{title})}/></td><td><input aria-label={tr("Дирижер ")+(index+1)} value={draft.kind==='service'?(p.conductedBy||p.rehearsedBy):p.rehearsedBy} maxLength={200} list="repertoire-conductors" placeholder={tr("Имя")} onChange={e=>item(index,draft.kind==='service'?{conductedBy:e.target.value,rehearsedBy:''}:{rehearsedBy:e.target.value})}/></td></tr>)}</tbody></table></div>
    {!draft.items.length&&<p className="muted">{tr("Произведения пока не добавлены.")}</p>}
    <button className="text-button" type="button" disabled={draft.items.length>=100} onClick={()=>edit({items:[...(current.current?.items||[]),{id:uid(),title:'',rehearsedBy:'',conductedBy:''}]})}><Plus size={18}/>{tr("Добавить произведение")}</button>
    <datalist id="repertoire-conductors">{conductors.map(c=><option key={c} value={c}/>)}</datalist>
    <label className="field"><span>{tr("Примечание")}</span><textarea aria-label={tr("Примечание")} value={draft.notes} maxLength={8000} rows={3} onChange={e=>edit({notes:e.target.value})}/></label>
    <div className="repertoire-save"><span role="status">{deleting?tr("Удаляем…"):saving?tr("Сохраняем…"):failed?(deleteFailed?tr("Не удалось удалить"):tr("Не удалось сохранить")):dirty?tr("Ожидаем сохранения…"):draft.version!==undefined?tr("Сохранено автоматически"):readOnly?'':tr("Изменения сохраняются автоматически")}</span>{(!!draft.version||manageEvents&&!!draft.eventId)&&<button type="button" className="text-button" onClick={()=>setRemove(true)}>{manageEvents?tr("Удалить встречу"):tr("Удалить запись репертуара")}</button>}</div>
    {failed&&<div className="alert" role="alert"><span>{tr(error)||tr("Проверьте соединение.")} {tr(" Введённые данные остаются на экране.")}</span><button type="button" className="text-button" onClick={()=>void (deleteFailed?deleteMeeting().then(ok=>{if(ok)open(null,'')}):flush())}>{tr("Повторить")}</button><button type="button" className="text-button" onClick={()=>{if(window.confirm(tr("Загрузить сохранённый репертуар? Несохранённый ввод будет потерян."))){const saved=latestMeetings.current.find(m=>m.id===draft.id);replace(null);open(saved||null)}}}>{tr("Загрузить сохранённое")}</button></div>}
    {remove&&<div className="hint" role="alert"><p>{manageEvents?<>{tr("Удалить встречу и её репертуар на ")}{format(draft.date)} {tr(" из обоих календарей? Прежние отметки останутся в архиве и исключатся из статистики.")}</>:<>{tr("Удалить только запись репертуара на ")}{format(draft.date)}{tr("? Встреча посещаемости и все её отметки сохранятся.")}</>}</p><div className="button-row"><button type="button" onClick={()=>setRemove(false)}>{tr("Оставить встречу")}</button><button type="button" className="danger" onClick={async()=>{if(await deleteMeeting())open(null,'')}}>{tr("Подтвердить удаление")}</button></div></div>}
    </fieldset>
   </form>}
  </section>}
  </>:<RepertoireReports readOnly={readOnly} state={state} today={today} view={view} titles={titles} busy={busy} error={error} command={command}/>}
  {adding&&<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="repertoire-add-title"><h2 id="repertoire-add-title">{adding.kind==='service'?tr("Добавить собрание"):tr("Добавить спевку")}</h2><form onSubmit={async e=>{e.preventDefault();const values=new FormData(e.currentTarget),date=String(values.get('date')),time=String(values.get('time')),eventId=uid(),kind=adding.kind,next={...blank(date,kind),time};const type=getCollectiveType();const systemTitle=type==='choir'||type==='orchestra'?undefined:defaultEventTitle(kind);const ok=manageEvents?await command('event',{eventId,date,time,kind,title:kindName[kind],systemTitle}):await command('repertoireSave',{meeting:next,beforeVersion:null});if(ok){setAdding(null);setMonth(date.slice(0,7));open(manageEvents?{...next,id:'event:'+eventId,eventId}:{...next,eventId:'repertoire:'+next.id,version:1},date);scrollToEditor()}else setAdding({...adding,error:tr("Не удалось добавить встречу. Проверьте соединение и повторите.")})}}>{adding.error&&<p role="alert" className="alert">{adding.error}</p>}<label className="field"><span>{tr("Дата")}</span><input name="date" type="date" required defaultValue={adding.date}/></label><label className="field"><span>{tr("Время")}</span><input name="time" type="time" required defaultValue={adding.kind==='service'?'10:00':'19:00'}/></label><div className="modal-actions"><button type="button" disabled={busy||readOnly} onClick={()=>setAdding(null)}>{tr("Назад")}</button><button className="primary" disabled={busy||readOnly}>{busy?tr("Сохраняем…"):tr("Добавить")}</button></div></form></section></div>}

 </div>;
}
