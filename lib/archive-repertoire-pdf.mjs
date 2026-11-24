import {tr,translated,uiLocale} from './i18n.mjs';
import {formatSongTitle} from './song-title-format.mjs';
const MONTHS=translated(['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь']);
const WEEKDAYS=translated(['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота']);
const BLUE=[79,129,189],INK=[45,53,65];
const weekday=date=>new Date(date+'T12:00:00Z').getUTCDay();
const rowNumber=cell=>Number(String(cell).match(/\d+$/)?.[0]);
const normalize=s=>s.trim().replace(/\s+/g,' ').replace(/["“”«»]/g,'').replace(/\(\s*/g,'(').replace(/\s*\)/g,')').toLocaleLowerCase('ru');
function title(item,kind){const who=kind==='service'?(item.conductedBy||item.rehearsedBy):(item.rehearsedBy||item.conductedBy);return formatSongTitle(item.title)+(who?' ('+who+')':'')}
// Source coordinates preserve the owner's blank lines and note order. Changed/new
// items use current values and are appended when no original text matches.
export function repertoireLines(m){
 const pending=m.items.map(item=>{const formatted=title(item,m.kind),raw=formatted.replace(formatSongTitle(item.title),item.title);return {text:formatted,key:normalize(formatted),raw:normalize(raw)}});
 const sourceKeys=(m.source?.rows||[]).map(r=>normalize(r.text));
 const sourceOrder=pending.map(item=>sourceKeys.findIndex(key=>key===item.key||key===item.raw));
 const preserveSource=sourceOrder.every((slot,i)=>slot>=0&&(!i||slot>sourceOrder[i-1]));
 const notes=[...new Set([m.label,m.notes,m.event?.reason].filter(Boolean))].join('\n').split('\n').filter(Boolean).map(text=>({text,key:normalize(text)}));
 const rows=[],start=rowNumber(m.source?.dateCell);let next=0;
 for(const source of preserveSource?m.source?.rows||[]:[]){
  const key=normalize(source.text),list=[pending,notes].find(list=>list.some(x=>x.key===key||x.raw===key));
  if(!list)continue;
  const index=list.findIndex(x=>x.key===key||x.raw===key),entry=list.splice(index,1)[0],offset=rowNumber(source.cell)-start,slot=Number.isFinite(offset)&&offset>=next&&offset<256?offset:next;
  while(rows.length<slot)rows.push('');rows.push(entry.text);next=rows.length;
 }
 for(const entry of [...pending,...notes])rows.push(entry.text);
 if(m.event?.status==='cancelled'&&!rows.some(s=>/отмен|не было/i.test(s)))rows.push(tr("Отменено"));
 else if(m.participation==='no'&&!rows.some(s=>/хор не (пел|участвовал)|отмен|не было/i.test(s)))rows.push(tr("Хор не пел"));
 return rows.length?rows:[''];
}
export function repertoireQuarter(meetings,year,quarter){
 const months=Array.from({length:3},(_,i)=>`${year}-${String(quarter*3+i+1).padStart(2,'0')}`);
 const columns=months.flatMap(month=>['service','rehearsal'].map(kind=>{
  const entries=meetings.filter(m=>m.date.startsWith(month)&&m.kind===kind);
  const counts=new Map();for(const m of entries)counts.set(weekday(m.date),(counts.get(weekday(m.date))||0)+1);
  const day=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]??(kind==='service'?0:4);
  const weeks=[];for(const m of entries){const week=Math.floor((Number(m.date.slice(8))-1+weekday(month+'-01'))/7);(weeks[week]??=[]).push(m)}
  return {month,kind,heading:WEEKDAYS[day],weeks};
 }));
 return {year,months,columns,weeks:Math.max(1,...columns.map(c=>c.weeks.length))};
}
// Six pairs of date/song columns, matching the source Sheet. Songs after the
// first line span the pair. Weeks align across all three months; headers repeat.
export function drawRepertoireQuarter(pdf,model,{left,right,top=25,bottom=15,onPage}){
 const width=pdf.internal.pageSize.getWidth(),height=pdf.internal.pageSize.getHeight(),usable=width-left-right,col=usable/6,dateWidth=4.6;
 const makeLayout=size=>{
  pdf.setFont('Archive','normal');pdf.setFontSize(size);
  const lineHeight=size*.35278*1.16;
  const groups=Array.from({length:model.weeks},(_,week)=>model.columns.map(column=>{
   const lines=[];
   for(const m of column.weeks[week]||[]){
    if(lines.length)lines.push({text:''});
    const values=repertoireLines(m);
    values.forEach((value,index)=>{
     // The first song shares its row with the day, subsequent songs span both cells.
     const first=index===0,parts=pdf.splitTextToSize(value,col-1.6-(first?dateWidth:0));
     (parts.length?parts:['']).forEach((text,n)=>lines.push({text,day:first&&n===0?String(Number(m.date.slice(8))):'',indent:first?dateWidth:0}));
    });
   }
   return lines;
  }));
  return {size,lineHeight,groups,total:groups.reduce((sum,g)=>sum+Math.max(1,...g.map(c=>c.length))*lineHeight+2.2,0)};
 };
 let layout=makeLayout(8);for(let size=7.75;layout.total>height-bottom-top-16&&size>=6.5;size-=.25)layout=makeLayout(size);
 function headers(){
  onPage();pdf.setFont('Archive','bold');pdf.setFontSize(15);pdf.setTextColor(...BLUE);
  model.months.forEach((m,i)=>pdf.text(MONTHS[Number(m.slice(5))-1],left+i*col*2+1,top+4.5));
  pdf.setFontSize(8);model.columns.forEach((c,i)=>{pdf.setTextColor(...(c.kind==='service'?BLUE:INK));pdf.text(c.heading,left+i*col+1,top+10)});
  pdf.setDrawColor(100,119,141);pdf.setLineWidth(.25);pdf.line(left,top+12,width-right,top+12);
  return top+12;
 }
 let y=headers();
 for(const group of layout.groups){
  const max=Math.max(1,...group.map(c=>c.length));let offset=0;
  const required=max*layout.lineHeight+2.2;
  if(y+required>height-bottom&&required<=height-bottom-top-12&&y>top+12){pdf.addPage();y=headers()}
  while(offset<max){
   let take=Math.floor((height-bottom-y-2.2)/layout.lineHeight);
   if(take<1){pdf.addPage();y=headers();continue}take=Math.min(take,max-offset);
   const h=take*layout.lineHeight+2.2;
   for(let c=0;c<6;c++){
    const x=left+c*col;pdf.setFillColor(...(c%2===0?[239,243,249]:[255,255,255]));pdf.rect(x,y,col,h,'F');
    pdf.setFontSize(layout.size);pdf.setFont('Archive','normal');
    for(let n=0;n<take;n++){
     const line=group[c][offset+n];if(!line)continue;const baseline=y+1.1+layout.lineHeight*(n+.79);
     pdf.setFont('Archive','normal');pdf.setTextColor(...INK);pdf.text(line.text,x+.8+(line.indent||0),baseline);
     if(line.day){pdf.setFont('Archive','bold');pdf.setTextColor(...(c%2===0?BLUE:INK));pdf.text(line.day,x+.65,baseline)}
    }
    pdf.setDrawColor(156,172,190);pdf.setLineWidth(c%2===0?.35:.12);pdf.line(x,y,x,y+h);
   }
   pdf.setDrawColor(156,172,190);pdf.setLineWidth(.35);pdf.line(width-right,y,width-right,y+h);
   pdf.setLineWidth(.15);pdf.line(left,y+h,width-right,y+h);y+=h;offset+=take;
   if(offset<max){pdf.addPage();y=headers()}
  }
 }
 return y;
}
