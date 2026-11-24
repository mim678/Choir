'use client';
import {tr,translated,uiLocale,voiceLabel,eventLabel} from '@/lib/i18n.mjs';


import React, {useEffect, useRef, useState, lazy, Suspense} from 'react';
import {useDesktopTransition} from './desktop-motion';
import {AttendancePercent,PercentScale,percentStyle} from './attendance-percent';
import {AttendanceMatrix} from './attendance-matrix';
import {MembershipTimeline} from './membership-timeline';
import {Search, Link as LinkIcon, Copy, Share2} from 'lucide-react';
import {LatenessReport} from './statistics-analytics';
const StatisticsCharts=lazy(()=>import('./statistics-charts'));
type Any = any;
const KIND:Any = translated({rehearsal:'Спевка', concert:'Выступление', service:'Служение'});
const LABEL:Any = translated({present:'Был', absent:'Не был', excused:'Освобождён', unknown:'Не заполнено', excluded:'Не участвовал в составе', paused:'Пауза', left:'Выбыл', notJoined:'Ещё не в составе', trial:'Испытательный срок · только спевки', cancelled:'Отменена'});
const SYMBOL:Any = translated({present:'✓', absent:'×', excused:'осв.', unknown:'', excluded:'·', paused:'П', left:'В', notJoined:'·', trial:'·', cancelled:'—'});
const dateText = (d:string) => new Date(d+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'});
const shortDate = (d:string) => d.slice(8,10)+'.'+d.slice(5,7);
const markKind=(cell:Any)=>cell.status==='excluded'&&cell.membershipStatus?cell.membershipStatus:cell.status;
const markLabel = (cell:Any,lateEnabled:boolean) => {
 const kind=markKind(cell);
 if(cell.status==='present'&&cell.late&&lateEnabled)return tr("Был · опоздал")+(cell.minutes!==null?tr(" на ")+cell.minutes+tr(" мин."):'');
 return LABEL[kind]+(['paused','left'].includes(kind)&&cell.membershipFrom?tr(" с ")+dateText(cell.membershipFrom):'')+(cell.recorded?tr(" · Архивная отметка: ")+LABEL[cell.recorded[0]]+tr(" (не учитывается в проценте)"):'');
};
function Legend({membership=false,table=false}:{membership?:boolean;table?:boolean}){return <div className="mark-legend">{['present','absent','excused',...(membership?(table?['paused']:['paused','left']):[]),...(!table?['excluded']:[]),'cancelled'].map(status=><span key={status}><Mark cell={{status}} compact lateEnabled={false}/>{LABEL[status]}</span>)}</div>;}
function Mark({cell, lateEnabled, compact=false}:{cell:Any;lateEnabled:boolean;compact?:boolean}) {
 const label = markLabel(cell,lateEnabled);
 return <span className={'report-mark mark-'+markKind(cell)} title={label} aria-label={label}>{compact ? SYMBOL[markKind(cell)]+(cell.late&&lateEnabled?' ⏱':'') : label}</span>;
}
function PersonDates({events,person,lateEnabled}:{events:Any[];person:Any;lateEnabled:boolean}) {
 const years: {year:string;dates:Any[]}[]=[];
 const dateCounts:Record<string,number>={};
 const ordered=events.map((e,index)=>({...e,index})).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)||a.id.localeCompare(b.id));
 for(const e of ordered){
  const year=e.date.slice(0,4);
  if(years.at(-1)?.year!==year)years.push({year,dates:[]});
  years.at(-1)!.dates.push(e);
  dateCounts[e.date]=(dateCounts[e.date]||0)+1;
 }
 return <div className="person-dates">
  <div className="person-date-legend"><Legend membership={!!person.membershipHistory}/>{lateEnabled&&<span>{tr("⏱ Опоздал")}</span>}</div>
  {years.map(({year,dates})=><section className="person-year" key={year} aria-label={tr("Посещения за ")+year}><h4>{year}</h4><div className="person-date-grid">{dates.map(e=>{
   const cell=person.attendance[e.index];
   const description=[dateText(e.date),eventLabel(e),!e.historical||dateCounts[e.date]>1?e.time:null,markLabel(cell,lateEnabled)].filter(Boolean).join(' · ');
   return <div key={e.id} className={'person-date mark-'+markKind(cell)} title={description} role="img" aria-label={description}><time dateTime={e.date}>{shortDate(e.date)}</time><Mark cell={cell} compact lateEnabled={lateEnabled}/>{dateCounts[e.date]>1&&<small>{e.time}</small>}</div>;
  })}</div></section>)}
 </div>;
}
function Counts({event:e}:{event:Any}) {
 return <><dl className="event-counts"><div className="count-present"><dt>{tr("Пришли")}</dt><dd>{e.present}</dd></div><div className="count-absent"><dt>{tr("Отсутствовали")}</dt><dd>{e.absent}</dd></div><div><dt>{tr("Всего хористов")}</dt><dd>{e.total}</dd></div></dl>
 <div className="attendance-bar" aria-hidden="true">{['present','absent','excused'].map(k=><span key={k} className={'bar-'+k} style={{flex:k==='unknown'&&e.historical?0:e[k]}}/>)}</div>
 <div className="event-notes">{e.historical&&<span>{tr("Всего — по отметкам таблицы")}</span>}{e.excused>0&&<span>{tr("Освобождены: ")}{e.excused}</span>}{e.percent!==null&&<span><AttendancePercent value={e.percent}/> {tr(" посещаемость")}</span>}</div></>;
}
export function StatisticsReport({stats, analytics, names=true, lateEnabled=false}:{stats:Any;analytics?:Any;names?:boolean;lateEnabled?:boolean}) {
 const [view,setView]=useState(names?'table':'dates'),[query,setQuery]=useState(''),[page,setPage]=useState(0),[member,setMember]=useState<number|null>(null);
 const viewMotion=useDesktopTransition<HTMLElement>(view);
 useEffect(()=>{setPage(0);setMember(null)},[stats.from,stats.to]);
 const events=stats.events||[], perPage=12, pages=Math.max(1,Math.ceil(events.length/perPage)), current=Math.min(page,pages-1);
 const shown=events.slice(current*perPage,(current+1)*perPage);
 const rows=stats.rows.map((r:Any,index:number)=>({...r,index})).filter((r:Any)=>(r.name+' '+r.voice).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 const person=member===null?null:stats.rows[member];
 const personRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(member!==null)personRef.current?.scrollIntoView({block:'start'});},[member]);
 const paging=<div className="report-pager"><button disabled={current===0} onClick={()=>setPage(current-1)}>{tr("Новее")}</button><span>{tr("Даты ")}{events.length?current*perPage+1:0}–{Math.min((current+1)*perPage,events.length)} {tr(" из ")}{events.length}</span><button disabled={current===pages-1} onClick={()=>setPage(current+1)}>{tr("Раньше")}</button></div>;
 return <section ref={viewMotion} className="statistics-report" aria-label={tr("Отчёт посещаемости")}>
  <div className="stat-grid report-overview">
   <div className="stat"><span>{tr("Проведено встреч")}</span><strong>{stats.held}</strong><small>{tr("Отменено: ")}{stats.cancelled}</small></div>
   <div className="stat"><span>{tr("В среднем приходили")}</span><strong>{stats.averagePresent??'—'}</strong><small>{tr("Человек на встречу")}</small></div>
   <div className="stat"><span>{tr("Посещений за период")}</span><strong>{stats.present}</strong><small>{tr("Пропусков: ")}{stats.absent}</small></div>
   <div className="stat"><span>{tr("Посещаемость")}</span><strong><AttendancePercent value={stats.percent}/></strong><small>{tr("По известным отметкам")}</small></div>
  </div>
  <p className="report-period">{dateText(stats.from)} — {dateText(stats.to)}</p>

  <div className="report-tabs" role="tablist" aria-label={tr("Вид статистики")}>{[['table',tr("Таблица")],['members',tr("По участникам")],['dates',tr("По датам")],...(analytics?[['late',tr("Опоздания")],['charts',tr("Графики")]]:[])].filter(([id])=>names||!['table','members'].includes(id)).map(([id,label])=><button key={id} role="tab" aria-selected={view===id} onClick={()=>{setView(id);setMember(null)}}>{label}</button>)}</div>
  {!events.length&&!['late','charts'].includes(view)&&<div className="panel empty"><h3>{tr("В этом периоде нет завершённых встреч")}</h3><p>{tr("Выберите другой год или период. Новая спевка попадёт в отчёт после нажатия «Завершить спевку».")}</p></div>}<>
  {view==='late'&&analytics&&<LatenessReport key={stats.from+stats.to} data={analytics} from={stats.from} to={stats.to} names={names} enabled={lateEnabled}/>}
  {view==='charts'&&analytics&&<Suspense fallback={<p className="hint" role="status">{tr("Загружаем графики…")}</p>}><StatisticsCharts key={stats.from+stats.to} data={analytics} from={stats.from} to={stats.to}/></Suspense>}
  {view==='dates'&&<><div className="report-heading"><h2>{tr("Кто был на каждой встрече")}</h2><span className="muted">{tr("Сначала последние даты")}</span></div>{paging}<div className="event-report-grid">{shown.map((e:Any,offset:number)=>{
   const index=current*perPage+offset;
   return <article key={e.id} className={'panel event-report '+(e.status==='cancelled'?'report-cancelled':'')}>
    <div className="event-report-title"><h3>{dateText(e.date)}</h3><span className="badge">{e.status==='cancelled'?tr("Отменена"):KIND[e.kind]}</span></div>
    <p className="muted">{eventLabel(e)}{!e.historical?' · '+e.time:''}</p>
    {e.status==='cancelled'?<p className="cancelled-description">{tr("Встреча отменена. Пропуски не начисляются.")}</p>:<><Counts event={e}/>{names&&<details className="event-people"><summary>{tr("Кто пришёл и кто отсутствовал")}</summary>{['present','absent','excused'].map(status=>{
      const people=stats.rows.filter((r:Any)=>r.attendance[index]?.status===status);
      return people.length>0&&<div className={'people-group group-'+status} key={status}><h4>{({present:tr("Пришли"),absent:tr("Отсутствовали"),excused:tr("Освобождены"),unknown:tr("Не заполнено")} as Any)[status]} · {people.length}</h4><ul>{people.map((r:Any,i:number)=><li key={i}>{r.name}{lateEnabled&&r.attendance[index].late&&<small> {tr(" · опоздал")}</small>}</li>)}</ul></div>;
    })}</details>}</>}
   </article>;
  })}</div>{pages>1&&paging}</>}
  {names&&view==='members'&&<label className="search report-search"><Search size={18}/><input aria-label={tr("Найти участника в статистике")} placeholder={tr("Имя или партия")} value={query} onChange={e=>setQuery(e.target.value)}/></label>}
  {view==='members'&&names&&<><div className="report-heading"><h2>{tr("Посещаемость участников")}</h2><span className="muted">{tr("Нажмите на участника — откроются даты")}{stats.rows.some((r:Any)=>r.membershipHistory)?tr(" и история состава"):''}</span></div>
   <PercentScale/>{person&&<div className="panel person-history" ref={personRef}><div className="panel-heading"><div><h3>{person.name}</h3><p className="muted">{tr("Был: ")}{person.present} {tr(" · Не был: ")}{person.absent}</p></div><button onClick={()=>setMember(null)}>{tr("Закрыть карточку")}</button></div><MembershipTimeline key={member} history={person.membershipHistory} expanded/><PersonDates events={events} person={person} lateEnabled={lateEnabled}/></div>}
   <div className="stats-members compact-grid">{rows.map((r:Any)=><article className="stats-member" key={r.index}><button className="member-history-button" onClick={()=>setMember(r.index)} aria-label={tr("Даты посещений: ")+r.name} aria-pressed={member===r.index}><div className="stats-member-heading"><div className="singer-name"><strong>{r.name}</strong>{r.voice&&<small>{voiceLabel(r.voice)}</small>}</div><strong className="member-percent"><AttendancePercent value={r.percent}/></strong></div><div className="member-progress" aria-hidden="true"><i style={{...percentStyle(r.percent),width:(r.percent||0)+'%',background:'var(--percent-color)'}}/></div><dl className="member-numbers"><div><dt>{tr("Был")}</dt><dd>{r.present}</dd></div><div><dt>{tr("Не был")}</dt><dd>{r.absent}</dd></div>{r.excused>0&&<div><dt>{tr("Осв.")}</dt><dd>{r.excused}</dd></div>}{lateEnabled&&r.late>0&&<div><dt>{tr("Опоздал")}</dt><dd>{r.late}</dd></div>}</dl><span className="member-history-label">{r.membershipHistory?tr("Даты и история состава"):tr("Посмотреть даты")}</span></button></article>)}</div>{!rows.length&&<p className="empty">{tr("Участники не найдены")}</p>}
  </>}
  {view==='table'&&names&&<><Legend table membership={stats.rows.some((r:Any)=>r.membershipHistory)}/><AttendanceMatrix stats={stats} rows={rows.filter((r:Any)=>!r.hideFromTable)} query={query} onQuery={setQuery} renderMark={cell=>['left','notJoined','excluded','trial'].includes(markKind(cell))?null:<Mark cell={cell} compact lateEnabled={lateEnabled}/>}/></>}
  </>
  {!names&&<p className="hint">{tr("Дирижёр открыл общие итоги без имён. Личные даты появятся, если он включит показ имён в настройках ссылки.")}</p>}
  <p className="footnote report-explanation">{tr("Отмены, освобождения и периоды вне состава не снижают процент. Опоздавший считается присутствовавшим. «Всего хористов» на встрече не равно количеству уникальных имён за все годы.")}</p>
 </section>;
}
export function ShareStatistics({share,busy,from,to,command,notify}:{share:Any;busy:boolean;from:string;to:string;command:(type:string,p:Any)=>Promise<boolean>;notify:(s:string)=>void}) {
 const [error,setError]=useState('');
 const url=typeof location!=='undefined'?location.origin+'/?'+new URLSearchParams({share:share.token,from,to}).toString():'';
 async function copy(){try{await navigator.clipboard.writeText(url);notify(tr("Ссылка скопирована"));setError('')}catch{setError(tr("Выделите ссылку в поле и скопируйте её вручную."))}}
 async function send(){try{await navigator.share({title:tr("Статистика хора"),url});setError('')}catch(e:Any){if(e.name!=='AbortError')setError(tr("Не удалось открыть отправку. Скопируйте ссылку."))}}
 return <div className="share-statistics"><p>{tr("Участники откроют отчёт без регистрации и смогут выбрать период. По ссылке доступен только просмотр.")}</p><label className="toggle-row"><span>{tr("Включить ссылку для просмотра")}</span><input type="checkbox" checked={share.enabled} disabled={busy} onChange={e=>command('share',{...share,enabled:e.target.checked})}/></label><label className="toggle-row"><span>{tr("Показывать имена и даты посещений")}</span><input type="checkbox" checked={share.names} disabled={busy} onChange={e=>command('share',{...share,names:e.target.checked})}/></label><p className="footnote">{share.names?tr("Любой получатель ссылки увидит имена и посещения участников."):tr("Сейчас по ссылке будут только общие итоги без имён.")} {tr(" Контакты и личные примечания скрыты.")}</p>
 {share.enabled&&<><label className="field"><span>{tr("Ссылка на выбранный период")}</span><input aria-label={tr("Публичная ссылка")} readOnly value={url} onFocus={e=>e.target.select()}/></label><div className="button-row"><button type="button" className="primary" onClick={copy}><Copy size={17}/> {tr(" Скопировать ссылку")}</button>{typeof navigator!=='undefined'&&!!navigator.share&&<button type="button" onClick={send}><Share2 size={17}/> {tr(" Отправить")}</button>}<a className="button" href={url} target="_blank" rel="noreferrer"><LinkIcon size={17}/> {tr(" Открыть отчёт")}</a><button type="button" disabled={busy} onClick={()=>command('share',{...share,rotate:true})}>{tr("Заменить ссылку")}</button></div><p className="footnote">{tr("Замена отключит старую ссылку. Отключение доступа действует сразу.")}</p></>}{error&&<p role="alert">{tr(error)}</p>}</div>;
}
