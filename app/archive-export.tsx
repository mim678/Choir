import {tr,translated,uiLocale,withCollectiveType} from '@/lib/i18n.mjs';
import React,{useState} from 'react';
import {exportArchive} from '@/lib/archive-data.mjs';
import {connectionFailure} from '@/lib/network-error.mjs';
import {accountFetch} from '@/lib/browser-session.mjs';
import {Download,FileText} from 'lucide-react';
import {canView} from '@/lib/permissions.mjs';
const reports=translated([['attendance','Посещаемость','A4 · вертикально · отметки по датам'],['repertoire','Исполняемый репертуар','A4 · горизонтально · кварталы'],['singing','Общее пение','A4 · горизонтально · песни, регенты, пианисты'],['members','Состав','A4 · вертикально · участники и статусы'],['statistics','Статистика','A4 · вертикально · итоги и сравнения'],['settings','Настройки','A4 · вертикально · расписание и права']]);
export function ArchiveExport({doc,today,online,pending,blocked}:{doc:any;today:string;online:boolean;pending:boolean;blocked:boolean}){
 const [details,setDetails]=useState(false);
 const [from,setFrom]=useState(today.slice(0,4)+'-01-01'),[to,setTo]=useState(today),[busy,setBusy]=useState(''),[error,setError]=useState(''),[saved,setSaved]=useState('');
 const first=[doc.availableFrom||today,today,...doc.state.events.map((e:any)=>e.date),...(doc.state.repertoire?.meetings||[]).map((m:any)=>m.date),...(doc.state.singing?.days||[]).map((d:any)=>d.date),...doc.state.members.flatMap((m:any)=>m.history.map((h:any)=>h.from))].sort()[0];
 const valid=!!from&&!!to&&from<=to&&from>='1900-01-01'&&to<='2200-12-31';
 async function exportFile(kind:string){
  if(!valid||blocked||busy)return;setBusy(kind);setError('');setSaved('');
  try{
   // A local archive contains the owner's current view, including pending edits.
   let archive;
   if(!doc.owner||(online&&!pending)){
    try{
     const response=await accountFetch('/api/choirs/'+doc.id+'/export?from='+from+'&to='+to,{cache:'no-store'});
     if(!response.ok){const body:any=await response.json().catch(()=>({}));throw Object.assign(new Error(body.error||tr("Не удалось получить архив")),{status:response.status});}
     archive=await response.json();
    }catch(e){if(!doc.owner||!connectionFailure(e))throw e;}
   }
   archive??=exportArchive(doc.state,{owner:true,access:doc.access,revision:doc.revision,songTitles:doc.songTitles,singingTitles:doc.singingTitles,from,to});
   const suffix=from+'_'+to,name=doc.state.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,80);
   let blob:Blob,filename:string;
   if(kind==='json'){blob=new Blob([JSON.stringify(archive,null,2)],{type:'application/json'});filename=name+tr("_полный-архив_")+today+'.json'}
   else {const {createArchivePdf,loadArchiveFonts}=await import('@/lib/archive-pdf.mjs');const pdf=createArchivePdf(archive,kind,await loadArchiveFonts(),{details});blob=pdf.output('blob');filename=name+'_'+withCollectiveType(doc.state,()=>reports.find(r=>r[0]===kind)![1])+'_'+suffix+'.pdf'}
   const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);setSaved(tr("Файл сформирован: ")+filename);
  }catch(e:any){setError(e.message||tr("Не удалось сформировать файл. Повторите попытку."))}finally{setBusy('')}
 }
 return <><div className="page-title"><div><h1>{tr("Выгрузка и печать")}</h1><p>{tr("Цветной PDF · A4 · поле для подшивки 25 мм.")}</p></div></div>
 <section className="panel archive-period" aria-label={tr("Период печатного архива")}><h2>{tr("Период PDF")}</h2><div className="period"><label className="field"><span>{tr("С")}</span><input aria-label={tr("Начало архива")} type="date" min="1900-01-01" max="2200-12-31" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="field"><span>{tr("По")}</span><input aria-label={tr("Конец архива")} type="date" min="1900-01-01" max="2200-12-31" value={to} onChange={e=>setTo(e.target.value)}/></label></div><div className="button-row"><button onClick={()=>{setFrom(today.slice(0,4)+'-01-01');setTo(today)}}>{tr("Этот год")}</button><button onClick={()=>{const y=String(+today.slice(0,4)-1);setFrom(y+'-01-01');setTo(y+'-12-31')}}>{tr("Прошлый год")}</button><button onClick={()=>{setFrom(first);setTo(today)}}>{tr("Вся история")}</button></div>{!valid&&<p className="alert">{tr("Проверьте даты начала и конца периода (1900–2200).")}</p>}</section>
 {blocked&&<p className="hint" role="status">{tr("Перед выгрузкой дождитесь сохранения ввода.")}</p>}{doc.owner&&(!online||pending)&&<p className="hint">{tr('Архив формируется из данных на этом устройстве и включает изменения в очереди.')}</p>}{error&&<p className="alert" role="alert">{tr(error)}</p>}{saved&&<p className="hint" role="status">{saved}</p>}{busy&&<p role="status">{tr("Формируем файл… Для большого архива потребуется немного времени.")}</p>}
 <label className="toggle-row"><span><strong>{tr("Подробности и справочники")}</strong><small>{tr("Добавить итоги, историю и словари")}</small></span><input type="checkbox" checked={details} onChange={e=>setDetails(e.target.checked)}/></label><div className="archive-grid">{reports.filter(([key])=>key==='settings'?doc.owner:canView(doc.access,key)).map(([key,title,description])=><section className="panel settings-card" key={key}><FileText size={23}/><h2>{title}</h2><p className="muted">{description}</p><button disabled={!!busy||blocked||!valid} onClick={()=>void exportFile(key)}><Download size={17}/>{tr("Скачать PDF: ")}{title}</button></section>)}</div>
 <section className="panel settings-card archive-json"><h2>{tr("Все данные · JSON")}</h2><p>{tr("Состав и его история, все встречи и отметки, репертуар, общее пение, отдельные личные словари, расписания и настройки. Включает весь сохранённый архив независимо от периода PDF; статистика рассчитана за выбранный период. Пароли и ссылки доступа не включаются.")}</p>{!doc.owner&&<p>{tr("В вашей выгрузке будут только разрешённые разделы и необходимые им сведения.")}</p>}<button disabled={!!busy||blocked||!valid} onClick={()=>void exportFile('json')}><Download size={17}/>{tr("Скачать все данные JSON")}</button><p className="footnote">{tr("JSON сохраняет исходные данные, включая технические связи и удалённые встречи. PDF предназначен для чтения и печати. Храните оба формата. Импорт в пустой хор переносит состав, отметки, репертуар и общее пение; настройки и права проверяйте отдельно.")}</p></section></>
}
