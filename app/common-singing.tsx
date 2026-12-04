import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Plus,Search,Trash2,X} from 'lucide-react';
import {scrollBehavior,useViewTransition} from './view-motion';
import {singingSong,singingKey,singingReport,singingSummary,searchSinging,singingServices} from '@/lib/common-singing.mjs';
import {SongTitleInput} from './song-title-input';
import {singingFrequency} from '@/lib/singing-frequency.mjs';
import './singing-report.css';

import type {EditorScope} from './editor-draft';
import {useSingingAutosave,type SingingItem as Item,type SingingDay as Day} from './singing-autosave';
type Singing={days:Day[];regents:string[];pianists:string[];settingsVersion?:number};
type Command=(type:string,payload:any)=>Promise<boolean>;
const empty:Singing={days:[],regents:[],pianists:[]};
const roles=translated([['regent','regents','Регент'],['pianist','pianists','Пианист']] as const);
const blank=():Item=>({id:crypto.randomUUID(),value:'',regent:'',pianist:''});
const padded=(day:Day)=>({...day,items:[...day.items,...Array.from({length:Math.max(0,5-day.items.length)},blank)]});
const fmt=(value:string)=>new Date(value+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});
const short=(value:string)=>new Date(value+'T12:00:00').toLocaleDateString(uiLocale());
const label=(song:any)=>song.number?`№ ${song.value}${song.title?' · '+song.title:''}`:song.title;
const sortOptions=translated([['popular','Самые исполняемые'],['rare','Редко исполняемые'],['recent','Недавние'],['oldest','Давно не исполняли']] as const);

export function CommonSinging({editorScope,readOnly=false,state,personalTitles=[],today,busy,error,command,onDirtyChange}:{editorScope?:EditorScope;readOnly?:boolean;state:{singing?:Singing};personalTitles?:string[];today:string;busy:boolean;error:string;command:Command;onDirtyChange:(dirty:boolean)=>void}){
 const singing=state.singing||empty;
 const services:Day[]=useMemo(()=>singingServices(singing),[singing]);
 const [period,setPeriod]=useState('all');
 const [view,setView]=useState('calendar'),[month,setMonth]=useState(today.slice(0,7)),[opening,setOpening]=useState(false),[query,setQuery]=useState(''),[sort,setSort]=useState('popular'),[keyboard,setKeyboard]=useState<'numeric'|'text'>('numeric');
 const editor=useRef<HTMLElement>(null);
 const viewMotion=useViewTransition<HTMLDivElement>(view),calendarMotion=useViewTransition<HTMLDivElement>(month);
 const report=useMemo(()=>singingReport(singing,today),[singing,today]);
 const years=[...new Set([today.slice(0,4),...services.map(d=>d.date.slice(0,4))])].sort().reverse();
 const range=useMemo(()=>period==='month'?{from:today.slice(0,7)+'-01',to:today.slice(0,7)+'-31'}:period==='all'?{}:{from:period+'-01-01',to:period+'-12-31'},[period,today]);
 const periodReport=useMemo(()=>singingReport(singing,today,range),[singing,today,range]);
 const maximum=useMemo(()=>periodReport.reduce((max:number,song:any)=>Math.max(max,song.count),0),[periodReport]);
 const summary=useMemo(()=>singingSummary(singing,today,range),[singing,today,range]);
 const totals=useMemo(()=>new Map(report.map((s:any)=>[s.key,s.count])),[report]);
 const filtered=useMemo(()=>searchSinging(periodReport,query).sort((a:any,b:any)=>(sort==='popular'?b.count-a.count:sort==='rare'?a.count-b.count:sort==='recent'?(b.last||'').localeCompare(a.last||''):(a.last||'').localeCompare(b.last||''))||label(a).localeCompare(label(b),'ru')),[periodReport,query,sort]);
 const {draft,current,dirty,saving,failed,deleting,deleteFailed,replace,edit,flush,remove}=useSingingAutosave(command,busy,onDirtyChange,editorScope,
  value=>singing.days.find(d=>(d.id||d.date)===value.id&&d.version===value.version)||null,
  value=>setMonth(value.date.slice(0,7)));
 const latestServices=useRef(services);latestServices.current=services;
 useEffect(()=>{
  if(!editorScope||dirty||saving||!draft||draft.version===undefined)return;
  const saved=services.find(d=>d.id===draft.id);
  if(!saved){replace(null);return;}
  const fields=(d:Day)=>[d.regent,d.pianist,d.items.filter(i=>i.value.trim()).map(i=>[i.id,singingSong(i.value).value,i.regent,i.pianist])];
  if(JSON.stringify(fields(draft))!==JSON.stringify(fields(saved)))replace(padded(structuredClone(saved)));
  else if(saved.version!==draft.version)replace({...draft,version:saved.version});
 },[services,draft,dirty,saving]);
 const navigating=useRef(false);
 async function open(date:string,id?:string,add=false){
  if(navigating.current||deleting||readOnly&&add)return false;
  navigating.current=true;setOpening(true);
  try{
   // Materialize the first empty service before adding a second one.
   if(add&&current.current&&current.current.version===undefined)edit(current.current);
   if(!await flush())return false;
   // flush may acknowledge an older snapshot while newer input is pending.
   if(!await flush())return false;
   const previous=current.current;
   const existing=latestServices.current.filter(d=>d.date===date).map(d=>previous?.id===d.id&&(previous.version||0)>(d.version||0)?previous:d);
   if(previous?.date===date&&previous.version!==undefined&&!existing.some(d=>d.id===previous.id))existing.push(previous);
   const selected=add?undefined:(id?existing.find(d=>d.id===id):existing[0]);
   const next=padded(structuredClone(selected||{id:crypto.randomUUID(),date,regent:'',pianist:'',items:[]}));
   replace(next);
   if(add){edit(next);void flush()}
   requestAnimationFrame(()=>{editor.current?.focus({preventScroll:true});if(window.innerWidth<1100)editor.current?.scrollIntoView({block:'start',behavior:scrollBehavior()})});
   return true;
  }finally{navigating.current=false;setOpening(false)}
 }
 function assign(field:'regent'|'pianist',name:string){if(readOnly)return;if(current.current)edit({...current.current,[field]:current.current[field]===name?'':name})}
 function update(index:number,change:Partial<Item>){if(readOnly)return;if(current.current)edit({...current.current,items:current.current.items.map((item,i)=>i===index?{...item,...change}:item)})}
 function move(delta:number){const d=new Date(month+'-15T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+delta);const next=d.toISOString().slice(0,7);if(next>='1900-01'&&next<='2200-12')setMonth(next)}
 const [year,monthNumber]=month.split('-').map(Number),offset=(new Date(year,monthNumber-1,1,12).getDay()+6)%7,days=new Date(year,monthNumber,0,12).getDate();
 const calendarDays=Array.from({length:Math.ceil((offset+days)/7)*7},(_,i)=>i<offset||i>=offset+days?null:month+'-'+String(i-offset+1).padStart(2,'0'));
 return <div ref={viewMotion} className="common-singing">
  <div className="page-title"><h1>{tr("Общее пение")}</h1></div>{readOnly&&<p className="hint">{tr("Только просмотр общего пения")}</p>}
  <nav className="repertoire-tabs singing-tabs" aria-label={tr("Разделы общего пения")}>{[['calendar',tr("Календарь")],['report',tr("Что пели")],['settings',tr("Настройки")]].filter(([key])=>!readOnly||key!=='settings').map(([key,title])=><button key={key} aria-pressed={key===view} onClick={()=>setView(key)}>{title}</button>)}</nav>
  {view==='calendar'&&<div className="singing-workspace">
   <section className="panel singing-calendar" aria-label={tr("Месячный календарь общего пения")}>
    <div className="singing-calendar-toolbar"><button type="button" className="icon-button" aria-label={tr("Предыдущий месяц")} disabled={month==='1900-01'} onClick={()=>move(-1)}><ChevronLeft size={20}/></button><label className="singing-month"><span>{new Date(month+'-01T12:00:00').toLocaleDateString(uiLocale(),{month:'long',year:'numeric'})}</span><input type="month" aria-label={tr("Месяц общего пения")} min="1900-01" max="2200-12" value={month} onChange={e=>{if(/^\d{4}-\d{2}$/.test(e.target.value)&&e.target.value>='1900-01'&&e.target.value<='2200-12')setMonth(e.target.value)}}/></label><button type="button" className="icon-button" aria-label={tr("Следующий месяц")} disabled={month==='2200-12'} onClick={()=>move(1)}><ChevronRight size={20}/></button><button type="button" className="text-button singing-today" onClick={()=>setMonth(today.slice(0,7))}>{tr("Сегодня")}</button></div>
    <div ref={calendarMotion} className="singing-month-grid">{[tr("Пн"),tr("Вт"),tr("Ср"),tr("Чт"),tr("Пт"),tr("Сб"),tr("Вс")].map(w=><span className="singing-weekday" key={w}>{w}</span>)}{calendarDays.map((date,i)=>{
     if(!date)return <span className="singing-empty" key={i}/>;
     const dayServices=services.filter(d=>d.date===date),count=dayServices.length;
     return <div key={date} className={'singing-date-cell'+(i%7===6?' is-sunday':'')+(date===today?' is-today':'')+(count?' has-songs':'')+(draft?.date===date?' is-selected':'')}>
      <button type="button" data-date={date} className="singing-day" aria-pressed={draft?.date===date} aria-current={date===today?'date':undefined} aria-label={`${fmt(date)}${count?tr(", служений: ")+count:''}`} disabled={opening||deleting} onClick={()=>void open(date)}><span>{Number(date.slice(-2))}</span>{count>0&&<small>{count}</small>}</button>
     </div>;
    })}</div>
    <p className="singing-calendar-hint">{tr("Выберите дату служения")}</p>
   </section>
   {draft&&<section ref={editor} tabIndex={-1} className="panel singing-editor" aria-label={tr("Песни выбранного служения")}>
    <div className="singing-editor-heading"><h2 title={fmt(draft.date)}>{new Date(draft.date+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long'})}</h2><div className="singing-editor-actions"><div className="singing-keyboard" role="group" aria-label={tr("Клавиатура для ввода")}><button type="button" aria-pressed={keyboard==='numeric'} onClick={()=>setKeyboard('numeric')}>{tr("Номера")}</button><button type="button" aria-pressed={keyboard==='text'} onClick={()=>setKeyboard('text')}>{tr("Названия")}</button></div><button type="button" className="icon-button singing-delete" aria-label={tr("Удалить служение")} title={tr("Удалить служение")} disabled={readOnly||opening||deleting} onClick={async()=>{if(window.confirm(tr("Удалить выбранное служение за {0} и все его песни?",[fmt(draft.date)])))await remove()}}><Trash2 size={18}/></button></div></div>
    <div className="singing-service-tabs" role="group" aria-label={tr("Служения выбранной даты")}>{[...services.filter(d=>d.date===draft.date),...(!services.some(d=>d.id===draft.id)?[draft]:[])].map((service,index)=><button type="button" key={service.id} aria-pressed={service.id===draft.id} disabled={opening||deleting} onClick={()=>{if(service.id!==draft.id)void open(service.date,service.id)}}>{tr("Служение {0}",[index+1])}</button>)}</div>
    <form onSubmit={e=>{e.preventDefault();void flush()}} onBlur={e=>{if(!failed&&e.target instanceof HTMLInputElement)void flush()}}><fieldset disabled={readOnly||opening||deleting} className="singing-fields">
     <div className="singing-credits">{roles.map(([field,list,title])=><div key={field} className="singing-credit"><span className="singing-role-label">{title}</span><div className="singing-person-options" role="group" aria-label={title+tr(" служения")}>{[...singing[list],...(draft[field]&&!singing[list].includes(draft[field])?[draft[field]]:[])].map(name=><button type="button" key={name} aria-pressed={draft[field]===name} onClick={()=>assign(field,name)}>{name}</button>)}{!singing[list].length&&!draft[field]&&<p>{tr("Имена — в «Настройках»")}</p>}</div></div>)}</div>
     {roles.map(([field,,title])=>{const names=[...new Set(draft.items.map(i=>i[field]).filter(Boolean))];return names.length>1?<p key={field} className="singing-legacy-note">{tr("Ранее у песен (")}{title.toLocaleLowerCase(uiLocale())}): {names.join(', ')}{tr(". Теперь выбор в шапке действует на всё служение.")}</p>:null})}
     <div className="singing-rows">{draft.items.map((item,index)=>{
      const song=singingSong(item.value),hint=song.number&&song.title?singingHintId(item.id):undefined;
      const titles=song.number?[]:personalTitles.filter(title=>!singingSong(title).number&&singingKey(title)!==singingKey(item.value));
      return <div className="singing-row" key={item.id}><div className="singing-entry"><div className="singing-value"><SongTitleInput inputMode={keyboard} label={tr("Песня ")+(index+1)} describedBy={hint} titles={titles} value={item.value} onChange={value=>update(index,{value})}/>{hint&&<div className="singing-song-hint" id={hint} aria-live="polite">{song.title}</div>}</div><button type="button" className="icon-button" aria-label={tr("Очистить строку ")+(index+1)} disabled={!item.value} onClick={()=>update(index,{value:'',regent:'',pianist:''})}><X size={16}/></button></div></div>;
     })}</div>
     <button type="button" className="text-button singing-add" disabled={draft.items.length>=100} onClick={()=>{if(current.current)edit({...current.current,items:[...current.current.items,blank()]})}}><Plus size={18}/>{tr("Добавить строку")}</button>
     <div className="singing-save" role="status">{deleting?tr("Удаляем…"):saving?tr("Сохраняем…"):failed?(deleteFailed?tr("Не удалось удалить"):tr("Не удалось сохранить")):dirty?(draft.items.some(i=>i.value.trim()&&singingSong(i.value).number&&!singingSong(i.value).title)?tr("Проверьте номер песни"):tr("Ожидаем сохранения…")):draft.version!==undefined?tr("Сохранено автоматически"):''}</div>
     {failed&&<div className="alert" role="alert"><span>{tr(error)||(deleteFailed?tr("Не удалось удалить служение. Проверьте соединение."):tr("Не удалось сохранить. Проверьте соединение."))} {tr(" Введённые данные остаются на экране.")}</span><button type="button" className="text-button" onClick={()=>void (deleteFailed?remove():flush())}>{tr("Повторить")}</button><button type="button" className="text-button" onClick={()=>{if(window.confirm(tr("Загрузить сохранённое служение? Несохранённый ввод будет потерян."))){const saved=latestServices.current.find(d=>d.id===draft.id);replace(saved?padded(structuredClone(saved)):null)}}}>{tr("Загрузить сохранённое")}</button></div>}
     <button type="button" className="singing-service-add" disabled={readOnly||opening||deleting} onClick={()=>void open(draft.date,undefined,true)}><Plus size={18}/>{tr("Добавить служение")}</button>
    </fieldset></form>
   </section>}
  </div>}
  {view==='report'&&<section className="singing-report" aria-label={tr("Статистика общего пения")}>
   <div className="singing-report-toolbar"><label className="field"><span>{tr("Период")}</span><select aria-label={tr("Период статистики пения")} value={period} onChange={e=>setPeriod(e.target.value)}><option value="all">{tr("За всё время")}</option><option value="month">{tr("Текущий месяц")}</option>{years.map(year=><option key={year} value={year}>{year} {tr(" год")}</option>)}</select></label><label className="search"><Search size={18}/><input aria-label={tr("Поиск песен общего пения")} placeholder={tr("Начало песни или номер")} value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
   <div className="singing-sort" role="group" aria-label={tr("Порядок песен")}>{sortOptions.map(([key,title])=><button type="button" key={key} aria-pressed={sort===key} onClick={()=>setSort(key)}>{title}</button>)}</div>
   <div className="singing-summary" aria-label={tr("Итоги выбранного периода")}>{[[summary.songs,tr("разных песен")],[summary.performances,tr("исполнений")],[summary.services,tr("служений с песнями")],[summary.average.toLocaleString(uiLocale(),{maximumFractionDigits:1}),tr("песен на служение")]].map(([value,title])=><div key={title}><strong>{value}</strong><span>{title}</span></div>)}</div>
   <p className="muted singing-report-note">{tr("Все внесённые песни считаются исполненными. Повтор песни в одном служении учитывается один раз. Итоги — за выбранный период.")}</p>
   <div className="singing-breakdowns">{([['regents',tr("Регенты")],['pianists',tr("Пианисты")],['months',tr("По месяцам")]] as const).map(([key,title])=><details className="panel singing-breakdown" key={key}><summary>{title}</summary>{summary[key].length?<table><thead><tr><th>{key==='months'?tr("Месяц"):tr("Имя")}</th><th>{tr("Служений")}</th><th>{tr("Исполнений")}</th></tr></thead><tbody>{summary[key].map((row:any)=><tr key={row.name||row.month}><th>{row.name||new Date(row.month+'-01T12:00:00').toLocaleDateString(uiLocale(),{month:'long',year:'numeric'})}</th><td>{row.services}</td><td>{row.performances}</td></tr>)}</tbody></table>:<p className="muted">{key==='months'?tr("За этот период записей нет."):tr("Имена у исполнений за этот период не указаны.")}</p>}</details>)}</div>
   {maximum>0&&<p className="singing-frequency-legend"><span>{tr("Частота за ")}{period==='all'?tr("всё время"):tr("период")}:</span><span>0</span><i aria-hidden="true"/><span>{maximum} {tr(" исп. = 100%")}</span></p>}
   <div className="singing-results" aria-live="polite">{filtered.map((song:any)=>{
    const {percent,hue}=singingFrequency(song.count,maximum);
    const frequencyLabel=tr("{0} исполнений из максимума {1} за {2} ({3}%)",[song.count,maximum,period==='all'?tr("всё время"):tr("период"),Math.round(percent)]);
    return <article className="panel singing-result" key={song.key}><h3>{label(song)}</h3><div className="singing-frequency" role="meter" aria-label={tr("Частота: ")+label(song)} aria-valuemin={0} aria-valuemax={maximum} aria-valuenow={song.count} aria-valuetext={frequencyLabel} title={frequencyLabel} style={{'--frequency-hue':hue,'--frequency-percent':percent+'%'} as React.CSSProperties}><span className="singing-frequency-label"><b>{song.count}</b><span>{tr("исп.")}</span></span><span className="singing-frequency-track" aria-hidden="true"><span className="singing-frequency-fill"/></span></div><p>{tr("Последнее: ")}<b>{short(song.last)}</b>{song.daysAgo>=0&&<> · {song.daysAgo===0?tr("сегодня"):tr("{0} дн. назад",[song.daysAgo])}</>}{period!=='all'&&<> {tr(" · Всего: ")}<b>{totals.get(song.key)}</b></>}</p><details><summary>{tr("Даты исполнения")}</summary><div className="singing-date-links">{song.services.map((service:{id:string;date:string;number:number})=><button key={service.id} onClick={async()=>{if(await open(service.date,service.id)){setView('calendar');setMonth(service.date.slice(0,7))}}}>{short(service.date)} · {tr("Служение {0}",[service.number])}</button>)}</div></details></article>;
   })}</div>
   {!filtered.length&&<div className="panel empty"><h3>{query?tr("Песни не найдены"):tr("За этот период песен нет")}</h3><p>{query?tr("Попробуйте другое начало названия или номер."):tr("Выберите другой период или внесите песни в календарь.")}</p></div>}
  </section>}
  {view==='settings'&&<div className="singing-settings"><p className="muted">{tr("Добавьте имена один раз, затем выбирайте их кнопками в шапке служения.")}</p>{roles.map(([,role,title])=><SingingPeople key={role} title={title==='Регент'?tr("Регенты"):tr("Пианисты")} role={role} singing={singing} busy={busy} error={error} command={command}/>)}</div>}
  {view==='calendar'&&<p className="singing-instructions">{tr("Чтобы ввести название песни, переключитесь на «Названия». Сохранённые названия появятся в отдельном словаре общего пения. По номеру подсказывается песня из «1 Тома».")}</p>}
 </div>;
}
const singingHintId=(id:string)=>'singing-hint-'+id;
function SingingPeople({title,role,singing,busy,error,command}:{title:string;role:'regents'|'pianists';singing:Singing;busy:boolean;error:string;command:Command}){
 const [name,setName]=useState(''),[failed,setFailed]=useState(false);
 return <section className="panel singing-people"><h2>{title}</h2><form onSubmit={async e=>{e.preventDefault();if(await command('singingPersonAdd',{role,name,beforeVersion:singing.settingsVersion||0})){setName('');setFailed(false)}else setFailed(true)}}><label className="field"><span>{tr("Имя")}</span><input aria-label={tr("Новое имя: ")+title} required maxLength={200} value={name} onChange={e=>setName(e.target.value)} placeholder={tr("Имя и фамилия")}/></label><button className="primary" disabled={busy||!name.trim()}>{tr("Добавить")}</button></form><div className="singing-person-list">{singing[role].map(person=><div key={person}><span>{person}</span><button className="icon-button" aria-label={tr("Удалить из списка {0}: {1}",[title,person])} disabled={busy} onClick={async()=>{setFailed(!await command('singingPersonRemove',{role,name:person,beforeVersion:singing.settingsVersion||0}))}}><X size={17}/></button></div>)}</div>{!singing[role].length&&<p className="muted">{tr("Список пока пуст.")}</p>}<p className="footnote">{tr("Удаление из списка сохраняет имя у уже записанных служений.")}</p>{failed&&<p className="alert" role="alert">{tr(error)||tr("Не удалось сохранить изменения")}</p>}</section>;
}
