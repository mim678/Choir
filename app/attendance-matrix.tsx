import {tr,translated,uiLocale,voiceLabel,eventLabel} from '@/lib/i18n.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {Maximize2,Minimize2,Search} from 'lucide-react';
import {AttendancePercent,PercentScale} from './attendance-percent';

export function AttendanceMatrix({stats,rows,query,onQuery,renderMark}:{stats:any;rows:any[];query:string;onQuery:(value:string)=>void;renderMark:(cell:any)=>React.ReactNode}) {
 const [expanded,setExpanded]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),openButton=useRef<HTMLButtonElement>(null);
 const panel=useRef<HTMLElement>(null),table=useRef<HTMLTableElement>(null),dates=useRef<HTMLTableRowElement>(null);
 useEffect(()=>{
  if(!expanded)return;
  const previous=document.body.style.overflow;
  dialog.current?.showModal();document.body.style.overflow='hidden';
  return()=>{dialog.current?.close();document.body.style.overflow=previous;openButton.current?.focus()};
 },[expanded]);
 useEffect(()=>{
  if(!table.current||!dates.current||!panel.current)return;
  const grid=table.current,row=dates.current,container=panel.current,mobile=matchMedia('(max-width:760px)');
  const scrollTarget=expanded?container:window;
  let offset=0,frame=0;
  // Horizontal overflow traps CSS sticky inside the table. Follow page scrolling
  // with the original date row so its columns stay aligned without a cloned header.
  const update=()=>{
   frame=0;
   const rect=row.getBoundingClientRect(),top=rect.top-offset;
   const bottom=grid.tBodies[0].getBoundingClientRect().bottom;
   const viewportTop=expanded?container.getBoundingClientRect().top+container.clientTop:0;
   const next=mobile.matches?Math.max(0,Math.min(viewportTop-top,bottom-top-rect.height)):0;
   if(next!==offset){offset=next;row.style.setProperty('--date-offset',`${offset}px`)}
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(update)};
  const resize=new ResizeObserver(schedule);
  resize.observe(grid);resize.observe(row);resize.observe(container);
  scrollTarget.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);
  mobile.addEventListener('change',schedule);update();
  return()=>{cancelAnimationFrame(frame);resize.disconnect();scrollTarget.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);mobile.removeEventListener('change',schedule);row.style.removeProperty('--date-offset')};
 },[expanded]);
 // Preserve each cell's original event index when displaying dates chronologically.
 const events=(stats.events||[]).map((e:any,index:number)=>({...e,index})).sort((a:any,b:any)=>(a.date+a.time).localeCompare(b.date+b.time)||a.id.localeCompare(b.id));
 const years=events.reduce((groups:any[],e:any)=>{
  const year=e.date.slice(0,4),last=groups.at(-1);
  if(last?.year===year)last.count++;else groups.push({year,count:1});
  return groups;
 },[]);
 const dateCounts=events.reduce((counts:Record<string,number>,e:any)=>{counts[e.date]=(counts[e.date]||0)+1;return counts},{});
 const content=<section ref={panel} className="matrix-panel" aria-label={tr("Участники и даты")}>
  <div className="report-heading"><div><h2>{tr("Участники и даты")}</h2><p className="muted">{rows.length} {tr(" участников · ")}{events.length} {tr(" дат · прокрутка в сторону")}</p></div><button ref={expanded?undefined:openButton} type="button" onClick={()=>setExpanded(!expanded)}>{expanded?<Minimize2 size={18}/>:<Maximize2 size={18}/>} {expanded?tr("Свернуть таблицу"):tr("На весь экран")}</button></div>
  <div className="matrix-tools"><label className="search report-search"><Search size={18}/><input aria-label={tr("Найти участника в статистике")} placeholder={tr("Имя или партия")} value={query} onChange={e=>onQuery(e.target.value)}/></label><PercentScale/></div>
  <div className="matrix-scroll" role="region" aria-label={tr("Таблица посещений по датам")} tabIndex={0}><table ref={table} className="attendance-matrix"><caption>{tr("Все даты выбранного периода. Процент участника — за весь период. Итоги включают весь хор и не меняются при поиске имени.")}</caption><thead><tr className="matrix-years"><th colSpan={2} scope="colgroup">{tr("Год")}</th>{years.map((group:any)=><th key={group.year} colSpan={group.count} scope="colgroup">{group.year}</th>)}</tr><tr ref={dates} className="matrix-dates"><th scope="col">{tr("Участник")}</th><th scope="col" className="matrix-percent">{tr("За период")}<small>%</small></th>{events.map((e:any)=><th scope="col" key={e.id}><span>{new Date(e.date+'T12:00:00').toLocaleDateString(uiLocale(),{day:'2-digit',month:'2-digit'})}</span>{e.status==='cancelled'&&<small title={tr("Отменена")} aria-label={tr("Отменена")}>{tr("Отм.")}</small>}{dateCounts[e.date]>1&&<small>{e.time}</small>}</th>)}</tr>
   {([['present',tr("Пришли")],['absent',tr("Отсутствовали")],['total',tr("Всего хористов")],...(stats.excused?[['excused',tr("Освобождены")]]:[]),['percent',tr("Посещаемость")]] as const).map(([key,label])=><tr className={'matrix-total total-'+key} key={key}><th scope="row">{label}</th><td className="matrix-percent">{key==='percent'?<AttendancePercent value={stats.percent}/>:null}</td>{events.map((e:any)=><td key={e.id}>{key==='percent'?<AttendancePercent value={e.status==='cancelled'?null:e.percent}/>:e.status==='cancelled'?'—':e[key]}</td>)}</tr>)}
  </thead><tbody>{rows.map((r:any)=><tr key={r.index}><th scope="row">{r.name}{r.voice&&<small>{voiceLabel(r.voice)}</small>}</th><td className="matrix-percent"><AttendancePercent value={r.percent}/></td>{events.map((e:any,i:number)=><td key={e.id}>{renderMark(r.attendance[e.index])}</td>)}</tr>)}</tbody></table>{!rows.length&&<p className="empty">{tr("Участники не найдены")}</p>}</div>
 </section>;
 return <>{!expanded&&content}<dialog className="matrix-dialog" ref={dialog} aria-label={tr("Таблица посещаемости на весь экран")} onCancel={e=>{e.preventDefault();setExpanded(false)}}>{expanded&&content}</dialog></>;
}
