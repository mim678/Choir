'use client';
import {tr,translated,uiLocale,voiceLabel,eventLabel} from '@/lib/i18n.mjs';

import React,{useState} from 'react';
import {Search,Clock,TrendingDown,TrendingUp,Minus} from 'lucide-react';
type Any=any;
export const numberText=(n:number|null|undefined,suffix='')=>n==null?'—':n.toLocaleString(uiLocale())+suffix;
export const dateText=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'short',year:'numeric'});
export function ComparisonNote({data,from,to}:{data:Any;from:string;to:string}){
 return <div className="analytics-comparison"><Clock size={18} aria-hidden="true"/><p><b>{tr("Стало:")}</b> {dateText(from)} — {dateText(to)}<br/><b>{tr("Было:")}</b> {dateText(data.comparison.from)} — {dateText(data.comparison.to)}<span>{data.comparison.kind==='year'?tr("Тот же отрезок прошлого года."):data.comparison.kind==='month'?tr("Тот же отрезок предыдущего месяца."):tr("Предыдущий период такой же длительности.")} {tr(" Сравнивайте также долю опозданий: число встреч может различаться.")}</span></p></div>;
}
export function Delta({now,before,lower=false,suffix=''}:{now:number|null;before:number|null;lower?:boolean;suffix?:string}){
 if(now==null||before==null)return <span className="analytics-delta neutral">{tr("Нет данных для сравнения")}</span>;
 const diff=Math.round((now-before)*10)/10,better=lower?diff<0:diff>0,Icon=diff>0?TrendingUp:diff<0?TrendingDown:Minus;
 return <span className={'analytics-delta '+(!diff?'neutral':better?'better':'worse')}><Icon size={15} aria-hidden="true"/>{!diff?tr("Без изменений"):`${diff>0?'+':''}${numberText(diff,suffix)}`}</span>;
}
export function AnalyticsMetric({title,now,before,suffix='',lower=false,note}:{title:string;now:number|null;before:number|null;suffix?:string;lower?:boolean;note?:string}){
 return <div className="analytics-metric"><span>{title}</span><strong>{numberText(now,suffix)}</strong><div>{tr("Было: ")}{numberText(before,suffix)}</div><Delta now={now} before={before} suffix={suffix==='%'?tr(" п. п."):suffix} lower={lower}/>{note&&<small>{note}</small>}</div>;
}
export function LatenessReport({data,from,to,names,enabled}:{data:Any;from:string;to:string;names:boolean;enabled:boolean}){
 const [query,setQuery]=useState(''),[order,setOrder]=useState('count');
 const t=data.total,p=data.comparison.total,has=data.hasRecordedAttendance,had=data.previousHasRecordedAttendance;
 const rows=data.lateRows.filter((r:Any)=>(r.name+' '+r.voice).toLocaleLowerCase(uiLocale()).includes(query.trim().toLocaleLowerCase(uiLocale()))).sort((a:Any,b:Any)=>order==='rate'?(b.rate??-1)-(a.rate??-1)||b.late-a.late:order==='improvement'?(b.previous.rate!==null&&b.rate!==null?b.previous.rate-b.rate:-Infinity)-(a.previous.rate!==null&&a.rate!==null?a.previous.rate-a.rate:-Infinity)||b.previous.late-a.previous.late:b.late-a.late||(b.rate??-1)-(a.rate??-1));
 return <div className="lateness-report">
  <div className="analytics-section-title"><div><p className="eyebrow">{tr("Вовремя — значит вместе")}</p><h2>{tr("Опоздания")}</h2></div><span className="badge">{tr("Только завершённые встречи")}</span></div>
  {!enabled&&<p className="hint">{tr("Учёт опозданий сейчас выключен в настройках. Здесь показаны ранее сохранённые отметки; новые опоздания нужно включить в «Настройках».")}</p>}
  <ComparisonNote data={data} from={from} to={to}/>
  <div className="analytics-metrics">
   <AnalyticsMetric title={tr("Всего опозданий")} now={has?t.late:null} before={had?p.late:null} lower note={tr("Одна отметка — одно опоздание")}/>
   <AnalyticsMetric title={tr("Доля посещений с опозданием")} now={t.lateRate} before={p.lateRate} suffix="%" lower/>
   <AnalyticsMetric title={tr("Минуты опозданий")} now={t.knownMinutes?t.minutes:null} before={p.knownMinutes?p.minutes:null} suffix={tr(" мин")} lower note={tr("Время указано у {0} из {1} опозданий",[t.knownMinutes,t.late])}/>
   <AnalyticsMetric title={tr("Среднее опоздание")} now={t.averageMinutes} before={p.averageMinutes} suffix={tr(" мин")} lower note={tr("Только записи с указанным временем")}/>
  </div>
  {!has&&<p className="hint">{tr("В выбранном периоде нет известных отметок посещаемости. Это отсутствие данных, а не подтверждение отсутствия опозданий.")}</p>}
  <section className="analytics-card late-distribution"><h3>{tr("На сколько опаздывали")}</h3><p>{tr("Без указанного времени — отдельная группа.")}</p><div className="duration-bars">{data.durationBuckets.map((b:Any)=><div key={b.key}><span>{tr(b.key)}</span><div className="duration-track"><i style={{width:(t.late?b.count/t.late*100:0)+'%'}}/></div><b>{b.count}</b></div>)}</div></section>
  {names?<><div className="report-heading"><h3>{tr("Кто чаще опаздывает")}</h3><span className="muted">{tr("Участников с опозданиями сейчас: ")}{data.lateRows.filter((r:Any)=>r.late>0).length}</span></div><div className="late-toolbar"><label className="search"><Search size={18}/><input aria-label={tr("Поиск в опозданиях")} placeholder={tr("Имя или партия")} value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="analytics-toggle" role="group" aria-label={tr("Порядок опозданий")}>{[['count',tr("По количеству")],['rate',tr("По доле")],['improvement',tr("Улучшились")]].map(([id,label])=><button key={id} aria-pressed={order===id} onClick={()=>setOrder(id)}>{label}</button>)}</div></div>
  <p className="analytics-caption">{tr("Было и стало — число опозданий. Доля = опоздания / посещения. Прочерк означает, что человек не посещал встречи в этом периоде. Поиск не меняет общие итоги.")}</p>
  <div className="late-table-wrap"><table className="late-table"><caption>{tr("Опоздания участников за выбранный и предыдущий периоды")}</caption><thead><tr><th>{tr("Участник")}</th><th>{tr("Было")}</th><th>{tr("Стало")}</th><th>{tr("Доля: было / стало")}</th><th>{tr("Изменение доли")}</th><th>{tr("Время / даты")}</th></tr></thead><tbody>{rows.map((r:Any,i:number)=><tr key={r.name+'-'+i}><th scope="row">{r.name}<small>{voiceLabel(r.voice)||tr("Без партии")}</small></th><td>{r.previous.present?r.previous.late:'—'}</td><td><b>{r.present?r.late:'—'}</b><small>{tr("Посещений: ")}{r.present}</small></td><td>{numberText(r.previous.rate,'%')} / <b>{numberText(r.rate,'%')}</b></td><td><Delta now={r.rate} before={r.previous.rate} lower suffix={tr(" п. п.")}/></td><td>{r.dates.length?<details><summary>{r.knownMinutes?numberText(r.minutes,tr(" мин")):tr("Время не указано")} {tr(" · Даты (")}{r.dates.length})</summary><ul>{r.dates.map((d:Any,j:number)=><li key={j}>{dateText(d.date)} · {d.time} · {d.minutes===null?tr("без времени"):numberText(d.minutes,tr(" мин"))}</li>)}</ul><small>{tr("Время у ")}{r.knownMinutes} {tr(" из ")}{r.late}</small></details>:<span className="muted">{tr("Нет опозданий")}</span>}</td></tr>)}</tbody></table></div>
  {!rows.length&&<div className="panel empty"><h3>{query?tr("Никого не найдено"):tr("Опоздания не отмечены")}</h3><p>{query?tr("Попробуйте другое имя или партию."):tr("В выбранном и предыдущем периодах нет сохранённых отметок опозданий.")}</p></div>}</>:<p className="hint">{tr("Имена скрыты владельцем. Доступна общая статистика опозданий.")}</p>}
  <p className="analytics-caption">{tr("Статистика отражает только внесённые отметки. Паузы, выбытие, отмены и освобождения не считаются опозданиями. Нулевая доля означает отсутствие отмеченных опозданий среди посещений.")}</p>
 </div>;
}
