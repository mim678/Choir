import {tr,translated,uiLocale} from '@/lib/i18n.mjs';
import React,{useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useDesktopTransition} from './desktop-motion';
import {repertoireStatistics} from '@/lib/repertoire-statistics.mjs';
import {RepertoireTitleEditor} from './repertoire-title-editor';
const tabs=translated([['songs','Произведения'],['conductors','Дирижёры'],['stale','Давно не пели']] as const);
type ReportTab=typeof tabs[number][0];
const pageSize=10;
const fmt=(d:string|null)=>d?new Date(d+'T12:00:00').toLocaleDateString(uiLocale()):'—';
export function RepertoireReports({readOnly=false,state,today,view,titles,busy,error,command}:{readOnly?:boolean;state:any;today:string;view:string;titles:string[];busy:boolean;error:string;command:(type:string,payload:any)=>Promise<boolean>}){
 const [year,setYear]=useState(today.slice(0,4)),[query,setQuery]=useState('');
 const [editing,setEditing]=useState<{before:string;version:number}|null>(null),[saved,setSaved]=useState('');
 const [tab,setTab]=useState<ReportTab>('songs'),[search,setSearch]=useState(''),[page,setPage]=useState(0);
 const reportId=useId();
 const viewMotion=useDesktopTransition<HTMLDivElement>(view+tab);
 const catalogRef=useRef<HTMLElement>(null),tableRef=useRef<HTMLDivElement>(null);
 const editPosition=useRef<{x:number;y:number;tableX:number;button:HTMLButtonElement}|null>(null);
 useLayoutEffect(()=>{
  if(editing||!editPosition.current)return;
  const position=editPosition.current;editPosition.current=null;
  // Renaming can replace the focused row. Restore focus without scrolling to its new alphabetical position.
  (position.button.isConnected?position.button:catalogRef.current)?.focus({preventScroll:true});
  if(tableRef.current)tableRef.current.scrollLeft=position.tableX;
  window.scrollTo({left:position.x,top:position.y,behavior:'instant'});
 },[editing]);
 function selectTab(next:ReportTab){setTab(next);setSearch('');setPage(0)}
 function tabKey(event:React.KeyboardEvent<HTMLButtonElement>){
  const index=tabs.findIndex(([key])=>key===tab);
  const next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:null;
  if(next===null)return;event.preventDefault();selectTab(tabs[next][0]);
  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next].focus();
 }
 const report=useMemo(()=>repertoireStatistics(state,year,today),[state,year,today]);
 const years=Array.from(new Set([today.slice(0,4),...(state.repertoire?.meetings||[]).map((m:any)=>m.date.slice(0,4))])).sort().reverse() as string[];
 if(view==='catalog')return <section ref={catalogRef} tabIndex={-1} className="panel repertoire-report" aria-label={tr("Общий репертуар")}><h2>{tr("Все произведения · ")}{report.songs.length}</h2><p className="muted">{tr("Все названия, когда-либо внесённые в исполняемый репертуар, включая удалённые из встреч. Нажмите на название, чтобы исправить его во всём календаре или объединить с другим произведением.")}</p><label className="field"><span>{tr("Найти произведение")}</span><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={tr("Название песни")}/></label><div ref={tableRef} className="table-wrap"><table><thead><tr><th>{tr("Произведение")}</th><th>{tr("Спевки")}</th><th>{tr("Собрания")}</th><th>{tr("Последнее исполнение")}</th></tr></thead><tbody>{report.songs.filter((s:any)=>s.title.toLocaleLowerCase('ru').includes(query.toLocaleLowerCase('ru'))).map((s:any)=><tr key={s.title}><td><button disabled={readOnly} className="repertoire-title-button" aria-label={tr("Изменить название: ")+s.title} onClick={e=>{editPosition.current={x:window.scrollX,y:window.scrollY,tableX:tableRef.current?.scrollLeft||0,button:e.currentTarget};setSaved('');setEditing({before:s.title,version:state.repertoire?.titleVersion||0})}}>{s.title}</button></td><td>{s.totalRehearsal}</td><td>{s.totalService}</td><td>{fmt(s.lastService)}</td></tr>)}</tbody></table></div>{saved&&<p role="status" className="hint">{saved}</p>}{!report.songs.length&&<p className="muted">{tr("Добавьте первое произведение в календаре.")}</p>}<p className="footnote">{tr("Счётчики — за всю историю. Исполнение — запись на собрании; спевки считаются отдельно.")}</p>{editing&&<RepertoireTitleEditor before={editing.before} titles={titles} catalog={report.songs.map((s:any)=>s.title)} meetings={state.repertoire?.meetings||[]} busy={busy} error={error} onClose={()=>setEditing(null)} onSave={async title=>{if(await command('repertoireTitleRename',{before:editing.before,title,beforeTitleVersion:editing.version})){setEditing(null);setSaved(tr("Название обновлено во всём календаре и статистике."))}}}/>}</section>;
 const source=tab==='songs'?report.top:tab==='conductors'?report.conductors:report.stale;
 const rows=source.filter((row:any)=>(row.title||row.name).toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')));
 const pages=Math.max(1,Math.ceil(rows.length/pageSize)),currentPage=Math.min(page,pages-1);
 const visible=rows.slice(currentPage*pageSize,(currentPage+1)*pageSize);
 const label=tab==='songs'?tr("Популярные произведения"):tab==='conductors'?tr("Статистика дирижёров"):tr("Давно не исполнялись");
 return <div className="repertoire-statistics">
  <div className="repertoire-report-toolbar">
   <div className="repertoire-stat-tabs" role="tablist" aria-label={tr("Разделы статистики репертуара")}>{tabs.map(([key,title])=><button key={key} id={reportId+'-'+key} role="tab" aria-selected={tab===key} aria-controls={reportId+'-panel'} tabIndex={tab===key?0:-1} onKeyDown={tabKey} onClick={()=>selectTab(key)}>{title}</button>)}</div>
   {tab!=='stale'?<label className="field report-year"><span>{tr("Год статистики")}</span><select value={year} onChange={e=>{setYear(e.target.value);setPage(0)}}>{years.map(y=><option key={y}>{y}</option>)}</select></label>:<span className="repertoire-report-scope">{tr("За всю историю")}</span>}
  </div>
  {tab!=='stale'&&<dl className="repertoire-stat-summary" aria-label={tr("Итоги за ")+year+tr(" год")}><div><dt>{tr("Спевок")}</dt><dd>{report.rehearsalMeetings}</dd></div><div><dt>{tr("Собраний")}</dt><dd>{report.serviceMeetings}</dd></div><div><dt>{tr("Произведений")}</dt><dd>{report.top.length}</dd></div></dl>}
  <div ref={viewMotion} id={reportId+'-panel'} role="tabpanel" aria-labelledby={reportId+'-'+tab} tabIndex={0}>
   <section className={'panel repertoire-report repertoire-stat-panel repertoire-stat-'+tab} aria-label={label}>
    <h2>{tab==='songs'?tr("Произведения за {0} год",[year]):tab==='conductors'?tr("Дирижёры за {0} год",[year]):tr("Не пели больше полугода")}</h2>
    {tab==='stale'?<p className="muted">{tr("Последнее исполнение на собрании — раньше ")}{fmt(report.cutoff)}{tr(". За всю историю.")}</p>:<details className="repertoire-counting"><summary>{tr("Как считаем")}</summary><p>{tr("По внесённым произведениям до ")}{fmt(today)}{tr(". Будущие и отменённые встречи, а также записи «хор не участвовал» исключены. Повтор песни в одной встрече считается один раз.")}</p><p>{tab==='songs'?tr("Сначала произведения с наибольшим числом исполнений на собраниях. Спевки считаются отдельно."):tr("Считаются песни на каждой встрече и число разных произведений. Если указано несколько дирижёров, песня учитывается у каждого.")}</p></details>}
    <label className="field repertoire-report-search"><span>{tab==='conductors'?tr("Найти дирижёра"):tr("Найти произведение")}</span><input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}} placeholder={tab==='conductors'?tr("Имя дирижёра"):tr("Название песни")}/></label>
    {!!rows.length&&<div className="table-wrap"><table><thead><tr><th scope="col">{tab==='conductors'?tr("Дирижёр"):tr("Произведение")}</th><th scope="col">{tab==='stale'?tr("Исполняли"):tab==='conductors'?tr("На спевках"):tr("Собрания")}</th><th scope="col">{tab==='stale'?tr("На спевке"):tab==='conductors'?tr("На собраниях"):tr("Спевки")}</th></tr></thead><tbody>{visible.map((row:any)=><tr key={row.title||row.name}>
     <td>{row.title||row.name}</td>
     <td>{tab==='stale'?fmt(row.lastService):tab==='conductors'?<><strong>{row.rehearsal}</strong><small>{row.rehearsalSongs} {tr(" разных")}</small></>:row.service}</td>
     <td>{tab==='stale'?fmt(row.lastRehearsal):tab==='conductors'?<><strong>{row.service}</strong><small>{row.serviceSongs} {tr(" разных")}</small></>:row.rehearsal}</td>
    </tr>)}</tbody></table></div>}
    {!rows.length&&<p className="repertoire-report-empty" role="status">{search.trim()?tr("Ничего не найдено. Попробуйте другое название или имя."):tab==='stale'?tr("Таких произведений нет."):tr("За этот год пока нет исполнений.")}</p>}
    {!!rows.length&&<div className="repertoire-report-pager" aria-label={tr("Страницы отчёта")}><span role="status">{currentPage*pageSize+1}–{Math.min((currentPage+1)*pageSize,rows.length)} {tr(" из ")}{rows.length}</span>{pages>1&&<div><button aria-label={tr("Предыдущая страница отчёта")} disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>{tr("Назад")}</button><button aria-label={tr("Следующая страница отчёта")} disabled={currentPage===pages-1} onClick={()=>setPage(currentPage+1)}>{tr("Далее")}</button></div>}</div>}
   </section>
  </div>
 </div>;
}
