import {tr,translated,uiLocale,voiceLabel,withCollectiveType} from './i18n.mjs';
import {repertoireQuarter,drawRepertoireQuarter} from './archive-repertoire-pdf.mjs';
import {jsPDF} from 'jspdf';
import {autoTable} from 'jspdf-autotable';
import {statistics,expected} from './domain.mjs';
import {linkedCalendar} from './meeting-links.mjs';
import {singingServices,singingSong,singingReport} from './common-singing.mjs';
import {calendarSongTitles,titleKey} from './repertoire.mjs';
import {formatSongTitle} from './song-title-format.mjs';
import {choirAnalytics} from './choir-analytics.mjs';
const fmt=d=>d?d.split('-').reverse().join('.'):'—';
const pct=v=>v===null||v===undefined?'—':v.toLocaleString(uiLocale())+'%';
const num=v=>v===null||v===undefined?'—':String(v);
const KIND=translated({rehearsal:'Спевка',service:'Служение',concert:'Выступление'});
const STATUS=translated({active:'Активный',paused:'Пауза',left:'Выбыл'});
const EVENT=translated({held:'Проведена',planned:'План',cancelled:'Отменена'});
export const REPORTS=translated({attendance:'Посещаемость',repertoire:'Исполняемый репертуар',singing:'Общее пение',members:'Состав',statistics:'Статистика',settings:'Настройки'});
const inPeriod=(d,p)=>d>=p.from&&d<=p.to;
export function archiveEvents(a){
 return a.events.filter(e=>!e.deleted&&inPeriod(e.date,a.period)).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time)||a.id.localeCompare(b.id));
}
function markSymbol(mark){return !mark?'?':mark[0]==='present'?mark[1]?tr("О")+(mark[2]>=100?'\n':'')+(mark[2]??''):'+':mark[0]==='absent'?tr("Н"):tr("ОСВ")}
export function attendanceCell(a,m,e){
 if(e.status==='cancelled')return tr("ОТМ");
 const mark=a.marks[e.id]?.[m.id];
 if(!expected(m,e))return mark?markSymbol(mark)+'*':'—';
 return markSymbol(mark);
}
export function archiveMeetings(a){
 const links=new Map(linkedCalendar(a.events,a.repertoire?.meetings||[]).filter(e=>!e.deleted&&e.repertoireId).map(e=>[e.repertoireId,e]));
 return (a.repertoire?.meetings||[]).filter(m=>inPeriod(m.date,a.period)).map(m=>({...m,event:links.get(m.id)})).sort((a,b)=>(a.date+(a.event?.time||a.time||'')).localeCompare(b.date+(b.event?.time||b.time||''))||a.id.localeCompare(b.id));
}
// Text-only vector PDF: embedded Cyrillic font, deterministic widths, automatic row pagination.
export function createArchivePdf(a,kind,fonts,options={}){
 return withCollectiveType(a,()=>renderArchivePdf(a,kind,fonts,options));
}
function renderArchivePdf(a,kind,fonts,{details=false}={}){
 if(!REPORTS[kind])throw new Error(tr("Неизвестный отчёт"));
 if(kind==='settings'?a.scope!=='all':!a.sections.includes(kind))throw new Error(tr("Нет доступа к разделу"));
 const landscape=['repertoire','singing'].includes(kind),pdf=new jsPDF({orientation:landscape?'landscape':'portrait',unit:'mm',format:'a4',compress:true,putOnlyUsedFonts:true});
 for(const [style,data] of Object.entries(fonts)){pdf.addFileToVFS('Archive-'+style+'.ttf',data);pdf.addFont('Archive-'+style+'.ttf','Archive',style)}
 pdf.setFont('Archive','normal');pdf.setProperties({title:REPORTS[kind]+' — '+a.name,subject:fmt(a.period.from)+' — '+fmt(a.period.to),creator:tr("Созвучие"),author:a.name});
 const width=pdf.internal.pageSize.getWidth(),height=pdf.internal.pageSize.getHeight(),left=25,right=12,usable=width-left-right;
 const top=25,blue=[54,92,137],ink=[38,51,68];
 let y=top,section=REPORTS[kind];const pageSections=new Map([[1,section]]);
 const page=(title,fresh=false)=>{
  if(y>top&&(fresh||y>height-47)){pdf.addPage();y=top}
  section=title;pageSections.set(pdf.internal.getCurrentPageInfo().pageNumber,section);
  if(!fresh){pdf.setFont('Archive','bold');pdf.setFontSize(10);pdf.setTextColor(...blue);pdf.text(title,left,y+3.5);y+=6.5}
 };
 function table(head,body,widths,options={}){
  if(!body.length)body=[head.map((_,i)=>i?'':tr("Нет записей"))];
  if(y>height-35){pdf.addPage();y=top;pageSections.set(pdf.internal.getCurrentPageInfo().pageNumber,section)}
  autoTable(pdf,{startY:y,margin:{left,right,top,bottom:16},tableWidth:usable,head:[head],body,
   styles:{font:'Archive',fontStyle:'normal',fontSize:8,cellPadding:1.1,lineColor:[205,217,231],lineWidth:.12,textColor:ink,overflow:'linebreak',valign:'top'},
   headStyles:{font:'Archive',fontStyle:'bold',fillColor:blue,textColor:255},alternateRowStyles:{fillColor:[243,247,252]},
   columnStyles:Object.fromEntries((widths||[]).map((w,i)=>[i,{cellWidth:w}])),rowPageBreak:'avoid',showHead:'everyPage',
   didDrawPage:()=>pageSections.set(pdf.internal.getCurrentPageInfo().pageNumber,section),...options});
  y=pdf.lastAutoTable.finalY+4;
 }
 function text(message){
  pdf.setFont('Archive','normal');pdf.setFontSize(8);pdf.setTextColor(...ink);
  for(const line of pdf.splitTextToSize(message,usable)){if(y>height-20){pdf.addPage();y=top;pageSections.set(pdf.internal.getCurrentPageInfo().pageNumber,section)}pdf.text(line,left,y+3);y+=3.6}y+=2;
 }
 function summaries(stats,analytics){
  page(tr("Итоги посещаемости"));
  table([tr("Показатель"),tr("Значение")],[
   [tr("Проведено встреч"),stats.held],[tr("Отменено встреч"),stats.cancelled],[tr("Участников с отметками"),stats.participants],[tr("Присутствий"),stats.present],[tr("Пропусков"),stats.absent],[tr("Не заполнено отметок"),stats.unknown],[tr("Освобождений"),stats.excused],[tr("Посещаемость"),pct(stats.percent)],[tr("В среднем") ,num(analytics?.total?.averagePresent)],[tr("Опозданий"),stats.late],[tr("Минут опоздания"),stats.minutes]
  ],[125,48]);
  page(tr("Итоги по участникам"));
  table([tr("Участник / партия"),tr("Был"),tr("Не был"),'?',tr("ОСВ"),tr("Опозд."),tr("Мин."),'%'],stats.rows.map(r=>[r.name+(r.voice?'\n'+voiceLabel(r.voice):''),r.present,r.absent,r.unknown,r.excused,r.late,r.minutes,pct(r.percent)]),[62,14,14,14,14,17,16,22]);
  if(analytics){
   page(tr("Динамика по месяцам"));
   const months=analytics.months||[];
   table([tr("Месяц"),tr("Встреч"),tr("Был"),tr("Не был"),'?',tr("Опозд."),'%'],months.map(m=>[m.key,m.held,m.present,m.absent,m.unknown,m.late,pct(m.percent)]),[35,23,23,23,23,23,23]);
   const voices=analytics.voices||[];
   if(voices.length){page(tr("Итоги по партиям"));table([tr("Партия"),tr("Был"),tr("Не был"),tr("Опозд."),'%'],voices.map(v=>[voiceLabel(v.key)||tr("Не указана"),v.present,v.absent,v.late,pct(v.percent)]),[65,27,27,27,27]);}
   if(analytics.lateRows?.length){page(tr("Опоздания по участникам"));table([tr("Участник"),tr("Количество / доля"),tr("Минуты"),tr("Даты и длительность")],analytics.lateRows.map(r=>[r.name+'\n'+voiceLabel(r.voice),r.late+' / '+pct(r.rate),r.knownMinutes?r.minutes:'—',r.dates.map(d=>fmt(d.date)+' '+d.time+' · '+(d.minutes===null?tr("не указано"):d.minutes+tr(" мин."))).join('\n')]),[45,31,27,70]);}
   if(analytics.years?.length){page(tr("Сравнение календарных лет"));table([tr("Год"),tr("Встреч"),tr("Был"),tr("Не был"),'?',tr("Опозд."),'%'],analytics.years.map(m=>[m.key,m.held,m.present,m.absent,m.unknown,m.late,pct(m.percent)]),[35,23,23,23,23,23,23]);}
   const comparison=analytics.comparison;
   if(comparison){page(tr("Сравнение периодов"));text(tr("Предыдущий период: ")+fmt(comparison.from)+' — '+fmt(comparison.to));table([tr("Показатель"),tr("Было"),tr("Стало")],[[tr("Завершённых встреч"),comparison.total.held,analytics.total.held],[tr("Присутствий"),comparison.total.present,analytics.total.present],[tr("Пропусков"),comparison.total.absent,analytics.total.absent],[tr("Нет отметки"),comparison.total.unknown,analytics.total.unknown],[tr("Посещаемость"),pct(comparison.total.percent),pct(analytics.total.percent)],[tr("Опозданий"),comparison.total.late,analytics.total.late],[tr("Доля опозданий"),pct(comparison.total.lateRate),pct(analytics.total.lateRate)]],[87,43,43]);}
  }
 }
 if(kind==='attendance'){
  const events=archiveEvents(a),members=a.members.filter(m=>m.history.some(h=>h.from<=a.period.to)||events.some(e=>a.marks[e.id]?.[m.id])).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  const stats=statistics(a,a.period.from,a.period.to),analytics=choirAnalytics(a,stats,{asOf:a.asOf||a.exportedAt.slice(0,10)});
  if(!events.length&&!members.length)text(tr("В выбранном периоде нет встреч и участников."));
  else {
  for(let offset=0;offset<Math.max(1,events.length);offset+=10){
   const block=events.slice(offset,offset+10);page(tr("Посещаемость"),true);
   text(tr("+ был · Н нет · О опоздал · ? нет отметки · — вне состава · ОСВ освобождён · ОТМ отмена · * вне итогов"));
   const cell=(usable-8-51-20)/Math.max(1,block.length);
   table(['№',tr("Участник"),tr("Партия"),...(block.length?block.map(e=>fmt(e.date).slice(0,5)+'\n'+e.date.slice(0,4)+'\n'+e.time+(e.status==='planned'?tr("\nплан"):'')):[tr("Нет дат")])],members.map((m,i)=>[i+1,m.name,voiceLabel(m.voice),...(block.length?block.map(e=>attendanceCell(a,m,e)):['—'])]),[8,51,20,...(block.length?block.map(()=>cell):[cell])],{styles:{font:'Archive',fontStyle:'normal',fontSize:8,cellPadding:1,lineColor:[205,217,231],lineWidth:.15,textColor:15,overflow:'linebreak'},headStyles:{font:'Archive',fontStyle:'bold',fillColor:blue,textColor:255,fontSize:7.5,cellPadding:.8},didParseCell:d=>{if(d.section!=='body'||d.column.index<3)return;const value=String(d.cell.raw);d.cell.styles.halign='center';if(value.startsWith('+')){d.cell.styles.fillColor=[226,243,233];d.cell.styles.textColor=[29,107,69]}else if(value.startsWith(tr("Н"))){d.cell.styles.fillColor=[252,234,234];d.cell.styles.textColor=[165,50,50]}else if(value.startsWith(tr('О'))){d.cell.styles.fillColor=[255,243,213];d.cell.styles.textColor=[145,94,19]}}});
  }
  if(details){summaries(stats,analytics);
  page(tr("Даты и отмены"));
  const statById=new Map(stats.events.map(e=>[e.id,e]));
  table([tr("Дата / время"),tr("Встреча / статус"),tr("Был / нет / ?"),tr("Примечание")],events.map(e=>{const r=statById.get(e.id);return [fmt(e.date)+'\n'+e.time,KIND[e.kind]+'\n'+EVENT[e.status],r?`${r.present} / ${r.absent} / ${r.unknown}`:tr("Не в итогах"),[e.reason,''].filter(Boolean).join('\n')]}),[28,48,29,68]);
  page(tr("Изменения состава"));
  table([tr("Участник / партия"),tr("С даты"),tr("Статус / состав"),tr("Основание")],members.flatMap(m=>{const h=[...m.history].sort((a,b)=>a.from.localeCompare(b.from)),before=h.filter(x=>x.from<a.period.from).at(-1);return [before,...h.filter(x=>inPeriod(x.from,a.period))].filter(Boolean).map(x=>[m.name+'\n'+(voiceLabel(m.voice)||''),fmt(x.from),STATUS[x.status]+'\n'+(x.level==='trial'?tr("Испытательный"):tr("Основной")),x.reason||''])}),[49,24,35,65]);
  }}
 }
 if(kind==='repertoire'){
  const meetings=archiveMeetings(a),quarters=[...new Set(meetings.map(m=>m.date.slice(0,4)+'-'+Math.floor((+m.date.slice(5,7)-1)/3)))];
  if(!quarters.length)text(tr("Нет записей"));
  for(const q of quarters){
   const [year,quarter]=q.split('-').map(Number);page(String(year),true);
   y=drawRepertoireQuarter(pdf,repertoireQuarter(meetings,year,quarter),{left,right,top,onPage:()=>pageSections.set(pdf.internal.getCurrentPageInfo().pageNumber,String(year))})+4;
  }
  if(details){
  page(tr("Репертуар"),true);
  table([tr("Дата / время"),tr("Встреча / статус"),tr("Произведение"),tr("Разучивал"),tr("Дирижировал"),tr("Примечание")],meetings.flatMap(m=>{
   const common=[fmt(m.date)+'\n'+(m.event?.time||m.time||''),KIND[m.kind]+'\n'+(m.event?.status==='cancelled'?tr("Отменена"):m.participation==='no'?tr("Не участвовал"):m.date>(a.asOf||a.exportedAt.slice(0,10))?tr("План"):'')];
   const rows=m.items.map(p=>[...common,formatSongTitle(p.title),p.rehearsedBy||'',p.conductedBy||'','']);
   const notes=[m.label,m.notes,m.event?.reason].filter(Boolean).join('\n');
   if(notes||!rows.length)rows.push([...common,'','','',notes||'—']);return rows;
  }),[26,34,74,36,36,54]);
  page(tr("Произведения"));
  const songs=new Map();for(const m of meetings){if(!m.event||m.event.status==='cancelled'||m.participation==='no'||m.date>(a.asOf||a.exportedAt.slice(0,10)))continue;for(const title of new Set(m.items.map(p=>formatSongTitle(p.title)))){const key=titleKey(title),r=songs.get(key)||{title,rehearsal:0,service:0,dates:[]};r[m.kind]++;r.dates.push(fmt(m.date));songs.set(key,r)}}
  table([tr("Произведение"),tr("Исполнено"),tr("Спевки"),tr("Даты")],[...songs.values()].sort((a,b)=>a.title.localeCompare(b.title,'ru')).map(r=>[r.title,r.service,r.rehearsal,r.dates.join(', ')]),[85,25,25,125]);
  page(tr("Сохранённые названия и дирижёры"));
  table([tr("Название произведения")],calendarSongTitles(a).map(t=>[t]));
  table([tr("Личный словарь репертуара")],(a.songTitles||[]).map(t=>[t]));
  table([tr("Дирижёры"),tr("Убраны из списка")],Array.from({length:Math.max(a.conductors?.length||0,a.removedConductors?.length||0)},(_,i)=>[a.conductors?.[i]||'',a.removedConductors?.[i]||'']),[130,130]);
  }
 }
 if(kind==='singing'){
  const days=singingServices(a.singing).filter(d=>inPeriod(d.date,a.period)).sort((a,b)=>a.date.localeCompare(b.date));
  table([tr("Дата"),tr("Песня"),tr("Регент"),tr("Пианист")],days.flatMap(d=>{const n=days.filter(x=>x.date===d.date).findIndex(x=>x.id===d.id)+1;return (d.items.length?d.items:[{value:tr("Песни не внесены")}]).map(i=>{const song=singingSong(i.value);const raw=a.singing.days.find(x=>(x.id||x.date)===d.id);return [fmt(d.date)+(days.filter(x=>x.date===d.date).length>1?' · '+n:''),song.number?song.value+' — '+song.title:song.title,raw?.regent??i.regent??'',raw?.pianist??i.pianist??'']})}),[30,130,50,50]);
  if(details){page(tr("Что пели"));
  table([tr("Песня"),tr("Исполнений"),tr("Последнее"),tr("Даты")],singingReport(a.singing,a.asOf||a.exportedAt.slice(0,10),a.period).map(r=>[r.number?r.value+' — '+r.title:r.title,r.count,fmt(r.last),(r.services||[]).map(d=>fmt(d.date)+' ('+d.number+')').join(', ')]),[105,25,30,100]);
  page(tr("Списки общего пения"));
  table([tr("Регенты"),tr("Пианисты")],Array.from({length:Math.max(a.singing?.regents?.length||0,a.singing?.pianists?.length||0)},(_,i)=>[a.singing?.regents?.[i]||'',a.singing?.pianists?.[i]||'']),[130,130]);
  table([tr("Личный словарь общего пения")],(a.singingTitles||[]).map(t=>[t]));}
 }
 if(kind==='members'){
  table([tr("Участник"),tr("Партия"),tr("С даты"),tr("Статус / состав"),tr("Причина")],a.members.flatMap(m=>(details?m.history.filter(h=>h.from<=a.period.to):m.history.filter(h=>h.from<=a.period.to).slice(-1)).map(h=>[m.name,voiceLabel(m.voice),fmt(h.from),STATUS[h.status]+'\n'+(h.level==='trial'?tr("Испытательный"):tr("Основной")),h.reason||''])),[43,22,24,33,51]);
 }
 if(kind==='statistics'){
  const stats=a.statistics;if(!stats)throw new Error(tr("Статистика недоступна"));summaries(stats,stats.analytics);
  page(tr("По датам"));table([tr("Дата"),tr("Встреча"),tr("Был"),tr("Не был"),'?',tr("Опозд."),'%'],stats.events.map(e=>[fmt(e.date)+'\n'+e.time,KIND[e.kind]+'\n'+EVENT[e.status],e.present,e.absent,e.unknown,e.late,pct(e.percent)]),[28,40,19,19,19,23,25]);
 }
 if(kind==='settings'){
  table([tr("Настройка"),tr("Значение")],[[tr("Название"),a.name],[tr("Часовой пояс"),a.timezone],[tr("Учёт опозданий"),a.lateEnabled?tr("Включён"):tr("Выключен")],[tr("Публичная статистика"),a.sharing?.enabled?tr("Включена"):tr("Выключена")],[tr("Показывать имена публично"),a.sharing?.names?tr("Да"):tr("Нет")]],[65,108]);
  table([tr("Расписание действует с"),tr("Дни недели"),tr("Время")],a.schedules.map(s=>[fmt(s.from),(s.weekdays||[s.weekday]).map(d=>[tr("Вс"),tr("Пн"),tr("Вт"),tr("Ср"),tr("Чт"),tr("Пт"),tr("Сб")][d]).join(', '),s.time]),[65,65,43]);
  page(tr("Помощники и права"));table([tr("Помощник"),tr("Права по разделам")],(a.assistants||[]).map(x=>[x.label||x.id,Object.entries(x.permissions||{}).map(([k,v])=>(REPORTS[k]||k)+': '+({none:tr("нет доступа"),view:tr("просмотр"),edit:tr("редактирование")}[v])).join('\n')||tr("Прежний полный доступ")]),[65,108]);
  if(details){page(tr("Журнал действий"));table([tr("Время UTC"),tr("Пользователь"),tr("Операция")],(a.audit||[]).map(x=>[x.at,x.actor,x.type]),[47,70,56]);}
 }
 // Small repeated header and folio; metadata remains in the digital archive.
 const pages=pdf.getNumberOfPages();
 for(let n=1;n<=pages;n++){
  pdf.setPage(n);pdf.setTextColor(...blue);pdf.setFont('Archive','bold');pdf.setFontSize(11);
  pdf.text(REPORTS[kind],left,12);
  if(kind==='repertoire'&&/^\d{4}$/.test(pageSections.get(n)||''))pdf.text(pageSections.get(n),width-right,12,{align:'right'});
  pdf.setFont('Archive','normal');pdf.setFontSize(8);pdf.setTextColor(...ink);
  const name=pdf.splitTextToSize(a.name,usable-65)[0];pdf.text(name,left,18);
  pdf.text(`${fmt(a.period.from)} — ${fmt(a.period.to)}`,width-right,18,{align:'right'});
  pdf.setDrawColor(161,183,207);pdf.setLineWidth(.25);pdf.line(left,21,width-right,21);
  pdf.setFontSize(7);pdf.setTextColor(100,115,133);pdf.text(`${n} / ${pages}`,width-right,height-8,{align:'right'});
 }
 return pdf;
}
let fontsPromise;
export async function loadArchiveFonts(){
 if(!fontsPromise)fontsPromise=Promise.all(['normal','bold'].map(async style=>{const response=await fetch('/fonts/ArchiveSans-'+(style==='normal'?'Regular':'Bold')+'.ttf');if(!response.ok)throw new Error(tr("Не удалось загрузить шрифт PDF. Проверьте соединение."));const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return [style,btoa(binary)]})).then(Object.fromEntries).catch(e=>{fontsPromise=null;throw e});
 return fontsPromise;
}
