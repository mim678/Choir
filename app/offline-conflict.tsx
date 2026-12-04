import React,{useEffect,useId,useRef,useState} from 'react';
import {currentAccount} from '@/lib/browser-session.mjs';
import {readOwnerDocument} from '@/lib/offline-documents.mjs';
import {tr,uiLocale} from '@/lib/i18n.mjs';

type Change={field:string;local:unknown;server:unknown};
type Conflict={revision:number;changes:Change[];localUnavailable?:boolean;reason?:string};
type Command={type:string;payload:Record<string,any>};
type RecordData=Record<string,any>;
type Props={
 choirId?:string;groupName:string;operation:string;command:Command;state?:RecordData;
 conflict:Conflict;busy:boolean;onResolve:(choice:'local'|'server')=>Promise<unknown>;
};

const fields:Record<string,string>={
 service:'Служение',person:'Имя',conductor:'Дирижер',titles:'Произведение',phase:'Участие в коллективе',member:'Участник',event:'Встреча',day:'Служение',meeting:'Встреча',marks:'Посещаемость',mark:'Посещаемость',
 name:'Имя',voice:'Партия',birthday:'Дата рождения',phone:'Телефон',status:'Статус',history:'История участия',
 level:'Состав',reason:'Причина',from:'Дата начала',kind:'Тип встречи',date:'Дата',time:'Время',title:'Название',
 deleted:'Удалено',lateEnabled:'Учитывать опоздания',timezone:'Часовой пояс',collectiveType:'Тип коллектива',
 regent:'Регент',pianist:'Пианист',regents:'Регенты',pianists:'Пианисты',items:'Произведения',value:'Песня',
 label:'Название',notes:'Примечание',participation:'Участие',rehearsedBy:'Дирижер',conductedBy:'Дирижер',
 weekdays:'Дни недели',weekday:'Дни недели',schedule:'Расписание спевок',schedules:'Расписание спевок',
 order:'Порядок песен',conductors:'Дирижёры',settings:'Настройки',scope:'Участие',role:'Роль',
};
const codeLabels:Record<string,Record<string,string>>={
 status:{active:'Активный',paused:'Пауза',left:'Выбыл',planned:'Запланирована',held:'Проведена',cancelled:'Отменена'},
 kind:{service:'Служение',rehearsal:'Спевка',concert:'Выступление'},level:{main:'Основной состав',trial:'Испытательный срок'},
 collectiveType:{choir:'Хор',orchestra:'Оркестр',children:'Детская группа',youth:'Молодёжная группа',other:'Другое'},
 participation:{yes:'Да',no:'Нет',unknown:'Не указано'},scope:{all:'Все встречи',rehearsals:'Только спевки'},
};
const weekdays=['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];
const metadata=new Set(['id','eventId','memberId','serviceId','version','settingsVersion','recordedAt','source']);

function displayDate(value:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(value)
  ? new Date(value+'T12:00:00').toLocaleDateString(uiLocale(),{day:'numeric',month:'long',year:'numeric'}) : value;
}
function describe(value:unknown,field:string):string{
 if(value==null||value==='')return tr('Нет значения');
 if(Array.isArray(value)){
  if(value[0]==='present'||value[0]==='absent'){
   if(value[0]==='absent')return tr('Не был');
   if(!value[1])return tr('Был');
   return value[2]==null?tr('Опоздание'):tr('Опоздание на {0} мин.',[value[2]]);
  }
  return value.map(item=>describe(item,field)).join('\n')||tr('Нет значения');
 }
 if(typeof value==='object'){
  const rows=Object.entries(value).filter(([key])=>!metadata.has(key));
  return rows.map(([key,v])=>[fields[key]?tr(fields[key]):'',describe(v,key)].filter(Boolean).join(' — ')).join('\n')||tr('Запись существует');
 }
 if(typeof value==='boolean')return value?tr('Да'):tr('Нет');
 if(typeof value==='number'&&(field==='weekday'||field==='weekdays')&&weekdays[value])return tr(weekdays[value]);
 const str=String(value);
 if(['date','from','birthday'].includes(field))return displayDate(str);
 return codeLabels[field]?.[str]?tr(codeLabels[field][str]):str;
}
function recordLabel(command:Command,state:RecordData|undefined){
 const p=command.payload;
 const member=state?.members?.find((m:RecordData)=>m.id===p.memberId);
 const event=state?.events?.find((e:RecordData)=>e.id===p.eventId);
 const day=p.day||state?.singing?.days?.find((d:RecordData)=>d.id===p.serviceId);
 const meeting=p.meeting||state?.repertoire?.meetings?.find((m:RecordData)=>m.id===p.meetingId);
 const date=p.date||day?.date||meeting?.date||event?.date||p.eventId?.match(/^regular:(\d{4}-\d{2}-\d{2})$/)?.[1];
 return [member?.name||p.name||p.beforeName,event?.title,date&&displayDate(date)].filter(Boolean).join(' · ');
}
function fieldLabel(path:string,command:Command,state:RecordData|undefined){
 const parts=path.split('.'),key=parts.at(-1)!;
 if(parts.includes('marks')||parts.includes('mark')){
  const member=state?.members?.find((m:RecordData)=>parts.includes(m.id));
  return member?.name||tr('Посещаемость');
 }
 if(command.type==='settings'&&key==='name')return tr('Название коллектива');
 const item=command.payload.day?.items?.find((i:RecordData)=>parts.includes(i.id))||command.payload.meeting?.items?.find((i:RecordData)=>parts.includes(i.id));
 if(parts[0]==='titles')return tr('Произведение');
 const title=item?.title||item?.value;
 return [fields[key]?tr(fields[key]):tr('Запись'),title].filter(Boolean).join(' · ');
}

export function describeUndelivered(change:Change,command:Command,state?:RecordData){
 const value=change.local==null&&command.type==='marks'?tr('Без отметки'):describe(change.local,change.field.split('.').at(-1)!);
 return [fieldLabel(change.field,command,state),value].join(' — ');
}

export function OfflineConflict({choirId,groupName,operation,command,state,conflict,busy,onResolve}:Props){
 const ref=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null);
 const titleId=useId(),descriptionId=useId();
 const [sending,setSending]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  const dialog=ref.current;
  dialog?.showModal();
  heading.current?.focus();
  return()=>dialog?.close();
 },[]);
 const [cached,setCached]=useState<RecordData>();
 useEffect(()=>{
  if(state||!choirId)return;
  let live=true;
  const user=currentAccount();
  void readOwnerDocument(user,choirId).then(doc=>{if(live&&currentAccount()===user)setCached(doc?.state)}).catch(()=>{});
  return()=>{live=false};
 },[state,choirId]);
 const recordState=state||cached;
 const context=recordLabel(command,recordState);
 async function choose(choice:'local'|'server'){
  if(busy||sending)return;
  setSending(true);setError('');
  try{await onResolve(choice)}catch(e){setError(e instanceof Error?tr(e.message):tr('Не удалось сохранить изменения'))}
  finally{setSending(false)}
 }
 return <dialog ref={ref} className="modal offline-conflict" aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={event=>event.preventDefault()}>
  <p className="conflict-context">{[groupName,operation,context].filter(Boolean).join(' · ')}</p>
  <h2 ref={heading} tabIndex={-1} id={titleId}>{tr('Какую версию сохранить?')}</h2>
  <p id={descriptionId}>{tr('Эту запись изменили и на устройстве, и на сервере.')}</p>
  {conflict.changes.map(({field,local,server})=><section className="conflict-change" key={field}>
   <h3>{fieldLabel(field,command,recordState)}</h3>
   <dl>{([['На устройстве',local],['На сервере',server]] as const).map(([label,value])=><div key={label}>
    <dt>{tr(label)}</dt><dd>{describe(value,field.split('.').at(-1)!)}</dd>
   </div>)}</dl>
  </section>)}
  {conflict.localUnavailable&&<p>{tr(conflict.reason||'Запись на сервере больше недоступна для этой правки.')}</p>}
  {error&&<p role="alert">{error}</p>}
  <div className="modal-actions">
   {!conflict.localUnavailable&&<button type="button" disabled={busy||sending} onClick={()=>void choose('local')}>{tr('Сохранить мою версию')}</button>}
   <button type="button" disabled={busy||sending} onClick={()=>void choose('server')}>{tr('Оставить версию с сервера')}</button>
  </div>
 </dialog>;
}
