import {tr,translated,uiLocale,voiceLabel,eventLabel} from '@/lib/i18n.mjs';
import React from 'react';
import {useDesktopTransition} from './desktop-motion';


export const calendarStatusLabels:Record<string,string>=translated({held:'Проведена',cancelled:'Отменена',planned:'Запланирована'});
export const calendarStatusSymbols:Record<string,string>={held:'✓',cancelled:'×',planned:'·'};
export function RehearsalCalendar({month,today,events,selected,onSelect,onAdd,disabled=false,label=tr("Месячный календарь спевок"),showEventLegend=true}:{month:string;today:string;events:any[];selected?:string;onSelect:(id:string)=>void;onAdd?:(date:string)=>void;disabled?:boolean;label?:string;showEventLegend?:boolean}) {
 const calendarMotion=useDesktopTransition<HTMLDivElement>(month);
 const [year,number]=month.split('-').map(Number);
 const offset=(new Date(year,number-1,1,12).getDay()+6)%7;
 const count=new Date(year,number,0,12).getDate();
 const size=Math.ceil((offset+count)/7)*7;
 return <section className="month-calendar panel" aria-label={label}>
  <div className="calendar-weekdays" aria-hidden="true">{[tr("Пн"),tr("Вт"),tr("Ср"),tr("Чт"),tr("Пт"),tr("Сб"),tr("Вс")].map(day=><span key={day}>{day}</span>)}</div>
  <div ref={calendarMotion} className="calendar-days">{Array.from({length:size},(_,index)=>{
   const day=index-offset+1;
   if(day<1||day>count)return <div key={index} className="calendar-blank" aria-hidden="true"/>;
   const date=month+'-'+String(day).padStart(2,'0'), meetings=events.filter(e=>e.date===date);
   const fullDate=new Date(date+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});
   return <div key={index} className={'calendar-day'+(index%7===6?' is-sunday':'')+(date===today?' is-today':'')} data-date={date}>
    {onAdd&&<button type="button" className="calendar-add-date" disabled={disabled} aria-label={tr("Добавить спевку: {0}",[fullDate])} title={tr("Добавить спевку: {0}",[fullDate])} onClick={()=>onAdd(date)}/>}
    <span className="calendar-number" aria-current={date===today?'date':undefined} title={date===today?tr("Сегодня"):fullDate}>{day}</span>
    {meetings.map(e=>{
     const showStatus=!(index%7===6&&e.status==='planned');
     const status=showStatus?calendarStatusLabels[e.status]:'';
     return <button key={e.id} type="button" className={'calendar-meeting'+(showStatus?' calendar-'+e.status:'')} aria-pressed={selected===e.id} aria-label={`${fullDate}, ${e.time}, ${eventLabel(e)}${status?' — '+status:''}`} title={`${e.time} · ${eventLabel(e)}${status?' · '+status:''}`} onClick={()=>onSelect(e.id)}>{showStatus&&<span aria-hidden="true">{calendarStatusSymbols[e.status]}</span>}{index%7!==6&&<span className="calendar-time">{e.time}</span>}{showStatus&&<span className="calendar-status">{status}</span>}</button>;
    })}
   </div>;
  })}</div>
  <div className="calendar-legend"><span><i className="legend-today"/>{tr("Сегодня")}</span>{showEventLegend&&<><span><i className="calendar-held">✓</i>{tr("Проведена")}</span><span><i className="calendar-cancelled">×</i>{tr("Отменена")}</span><span><i className="calendar-planned">·</i>{tr("Запланирована")}</span></>}</div>
  {onAdd&&<p className="calendar-add-hint">{tr("Нажмите на дату, чтобы добавить спевку. На встречу — чтобы отметить посещаемость.")}</p>}
 </section>;
}
