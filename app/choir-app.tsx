'use client';
import {tr,translated,uiLocale,voiceLabel,eventLabel,canonicalVoice,setCollectiveType} from '@/lib/i18n.mjs';


import {supportDraftPrefix,supportCursorKey} from '@/lib/support-draft.mjs';
import {createEntry,foldConflict,prepareEntry,resolveEntry,offlineTypes,outboxPrefix,projectOutbox,readOutbox,removeEntry,restoreLegacyBase,storeEntry} from '@/lib/offline-outbox.mjs';
import {accountFetch,currentAccount,setAccountScope,endAccountSession,lastOfflineAccount,matchesOfflineAccount,markOfflineSignout} from '@/lib/browser-session.mjs';
import {readOwnerDocument,writeOwnerDocument,removeOwnerDocument,clearOwnerDocuments,listOwnerDocumentIds} from '@/lib/offline-documents.mjs';
import {connectionFailure} from '@/lib/network-error.mjs';
import {OfflineConflict,describeUndelivered} from './offline-conflict';
import {recoverEditorDrafts,clearEditorDrafts} from './editor-draft';
import {readBackgroundEntry,forgetBackgroundEntry,queueBackgroundEntry} from '@/lib/background-outbox.mjs';
import {LanguageSetting,rememberLanguage,useLanguage} from './language';
import {TimezoneField} from './timezone-field';
import {DeleteCollective} from './delete-collective';
import {collectiveType} from '@/lib/collective-type.mjs';
import {defaultEventTitle} from '@/lib/meeting-links.mjs';
import {deviceTimezone,DEFAULT_TIMEZONE} from '@/lib/timezones.mjs';
import {ArchiveExport} from './archive-export';
import {AssistantAccess} from './assistant-access';
import {accessFor,canView,canEdit,commandAllowed} from '@/lib/permissions.mjs';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {scrollBehavior,useViewTransition} from './view-motion';
import {RehearsalCalendar} from './rehearsal-calendar';
import {PwaInstallProvider,usePwaInstall} from './pwa-install';
import {EventAddMenu} from './event-add-menu';
import {Conductors} from './conductors';
import {CommonSinging} from './common-singing';
import {HelpPage} from './help';
import {SupportChat} from './support-chat';
import {TableImport,ImportNotifications} from './table-import';
import {RepertoireCalendar} from './repertoire-calendar';
import {StatisticsReport,ShareStatistics} from './statistics-report';
import {choirAnalytics} from '@/lib/choir-analytics.mjs';
import './statistics-analytics.css';
import {transitionLabel} from './membership-timeline';
import {calendar,date,eventDeletionSnapshot,memberDeletionSnapshot,formatMemberPhone,memberPhonePattern,markable,phase,scheduleDays,statistics,today,validateImport} from '@/lib/domain.mjs';
import {Phone,Music2,MicVocal,BookOpen,CalendarDays,Users,ChartNoAxesCombined,Settings,Plus,ChevronLeft,ChevronRight,Check,X,Clock,Search,Link as LinkIcon,WifiOff,LogOut,Download,Upload,MoreHorizontal,Trash2,Undo2,Menu,ShieldCheck} from 'lucide-react';
type Any=any;
const queueLabel:Record<string,string>={
 marks:'Посещаемость',event:'Добавить мероприятие',eventDelete:'Удалить мероприятие',eventStatus:'Статус мероприятия',
 member:'Добавить участника',memberEdit:'Карточка участника',memberDelete:'Удалить участника',phase:'Участие в коллективе',settings:'Настройки',schedule:'Расписание спевок',
 conductorAdd:'Дирижёры',conductorEdit:'Дирижёры',conductorDelete:'Дирижёры',repertoireSave:'Репертуар',repertoireDelete:'Репертуар',repertoireTitleRename:'Репертуар',
 singingSave:'Общее пение',singingDelete:'Общее пение',singingPersonAdd:'Общее пение',singingPersonRemove:'Общее пение',
};
const VOICES=['Сопрано','Альт','Тенор','Бас'];
const voiceKey=(value:string)=>canonicalVoice(value).trim().toLocaleLowerCase('ru');
const DAYS=translated(['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота']);
const STATUS:Any=translated({active:'Активный',paused:'Пауза',left:'Выбыл'});
const KIND:Any=translated({rehearsal:'Спевка',service:'Служение',concert:'Выступление'});
const fmt=(d:string,options:Intl.DateTimeFormatOptions={day:'numeric',month:'long'})=>new Date(d+'T12:00:00').toLocaleDateString(uiLocale(),options);
const monthBounds=(month:string)=>[month+'-01',new Date(+month.slice(0,4),+month.slice(5,7),0,12).toLocaleDateString('en-CA')];
const undeliveredPrefix=(u:string)=>'choir:undelivered:'+encodeURIComponent(u)+':';
const uid=()=>typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>}
function CollectiveTypeField(props:React.SelectHTMLAttributes<HTMLSelectElement>){
 return <Field label={tr("Тип коллектива",[],undefined,'other')}>
  <select name="collectiveType" required {...props}>
   <option value="" disabled>{tr("Выберите тип коллектива",[],undefined,'other')}</option>
   <option value="choir">{tr("Хор",[],undefined,'choir')}</option>
   <option value="orchestra">{tr("Оркестр",[],undefined,'choir')}</option>
   <option value="children">{tr("Детская группа",[],undefined,'choir')}</option>
   <option value="youth">{tr("Молодёжная группа",[],undefined,'choir')}</option>
   <option value="other">{tr("Другое",[],undefined,'choir')}</option>
  </select>
 </Field>;
}
function MemberContacts({member,readOnly=false}:{member?:{phone?:string;birthday?:string};readOnly?:boolean}){
 const [phone,setPhone]=useState(member?.phone||'');
 const canCall=new RegExp('^'+memberPhonePattern+'$').test(phone);
 const callLabel=tr("Позвонить");
 return <>
  {(!readOnly||member?.birthday)&&<Field label={tr("День рождения")}>
   <input type="date" name="birthday" defaultValue={member?.birthday} readOnly={readOnly}/>
  </Field>}
  {(!readOnly||phone)&&<div className="member-phone-row">
   <Field label={tr("Телефон")}>
    <input type="tel" name="phone" dir="ltr" autoComplete="off" placeholder="+" value={phone}
     readOnly={readOnly} pattern={memberPhonePattern} title={tr("Введите номер с кодом страны.")}
     onChange={event=>setPhone(formatMemberPhone(event.target.value))}/>
   </Field>
   {canCall?<a className="button member-call" href={'tel:'+phone} aria-label={callLabel} title={callLabel}><Phone size={18}/></a>
    :<button className="member-call" type="button" disabled aria-label={callLabel}><Phone size={18}/></button>}
  </div>}
 </>;
}
function Empty({title,children}:{title:string;children:React.ReactNode}){return <div className="empty"><Music2 size={32}/><h3>{title}</h3><p>{children}</p></div>}
async function api(path:string,body?:Any,method=body?'POST':'GET'):Promise<Any>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try {
  const r=await accountFetch('/api/'+path,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store',signal:controller.signal});
  if(!r.ok){const data:Any=await r.json().catch(()=>({}));throw Object.assign(new Error(tr(data.error)||tr("Ошибка запроса")),{status:r.status,retry:data.retry});}
  return await r.json();
 }finally{clearTimeout(timer);}
}
export default function ChoirApp(){const language=useLanguage();return <PwaInstallProvider><ChoirWorkspace language={language}/></PwaInstallProvider>;}
function ChoirWorkspace({language}:{language:string}){
 const {isApp,requestInstall}=usePwaInstall();
 const [repertoireDirty,setRepertoireDirty]=useState(false),[singingDirty,setSingingDirty]=useState(false);
 const [user,setUser]=useState(''),[choirs,setChoirs]=useState<Any[]>([]),[doc,setDoc]=useState<Any>(null),[tab,showTab]=useState('events'),[month,setMonth]=useState(''),[selected,setSelected]=useState(''),[query,setQuery]=useState(''),[voice,setVoice]=useState(''),[rosterVoice,setRosterVoice]=useState(''),[dialog,setDialog]=useState<Any>(null),[error,setError]=useState(''),[toast,setToast]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false),[online,setOnline]=useState(true),[queue,setQueue]=useState<Any[]>([]),[publicData,setPublicData]=useState<Any>(null),[publicToken,setPublicToken]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[menu,setMenu]=useState(false),[showArchived,setShowArchived]=useState(false),[publicLoading,setPublicLoading]=useState(false);
 function setTab(next:string){
  const url=new URL(location.href);
  if(next==='assistants'&&url.searchParams.get('tab')!=='assistants'){
   history.replaceState({...history.state,choirTab:tab},'');
   url.searchParams.set('tab','assistants');history.pushState({choirTab:next},'',url);
  }else if(next!=='assistants'&&url.searchParams.get('tab')==='assistants'){
   url.searchParams.delete('tab');history.replaceState({choirTab:next},'',url);
  }
  showTab(next);
 }
 useEffect(()=>{
  const restore=(event:PopStateEvent)=>showTab(new URL(location.href).searchParams.get('tab')||event.state?.choirTab||'events');
  window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);
 },[]);
 useEffect(()=>{
  const preventTextMenu=(event:MouseEvent)=>{
   if(event.target instanceof Element&&!event.target.closest('input,textarea,[contenteditable="true"]'))event.preventDefault();
  };
  document.addEventListener('contextmenu',preventTextMenu);
  return()=>document.removeEventListener('contextmenu',preventTextMenu);
 },[]);
 const contentMotion=useViewTransition<HTMLDivElement>(`${ready}:${doc?.id}:${tab}`);
 const publicRequest=useRef(0),attendanceRef=useRef<HTMLElement>(null),focusAttendance=useRef(false);
 useEffect(()=>{if(focusAttendance.current&&!dialog&&attendanceRef.current){focusAttendance.current=false;attendanceRef.current.focus({preventScroll:true});attendanceRef.current.scrollIntoView({block:'start',behavior:scrollBehavior()});}},[selected,dialog]);
 const loadRequest=useRef(0),requestedChoir=useRef(''),listRequest=useRef(0),choirsRef=useRef<Any[]>([]);
 const deletedChoirs=useRef(new Set<string>());
 const warmed=useRef(new Map<string,number>());
 useEffect(()=>{
  if(!user||!choirs.length||!online)return;
  let cancelled=false;
  async function prepare(){
   for(const row of choirs){
    if(cancelled||signingOut.current||currentAccount()!==user||!navigator.onLine)return;
    if(row.id===doc?.id||row.owner!==user||deletedChoirs.current.has(row.id))continue;
    if(warmed.current.has(row.id)&&warmed.current.get(row.id)===row.revision)continue;
    try{
     const stored=await readOwnerDocument(user,row.id);
     if(!stored||stored.revision!==row.revision||!stored.offlineBase){
      const data=await api('choirs/'+row.id);
      if(cancelled||signingOut.current||currentAccount()!==user||deletedChoirs.current.has(row.id))return;
      if(data.owner)await writeOwnerDocument(user,data);
     }
     warmed.current.set(row.id,row.revision);
    }catch(e){if(connectionFailure(e))return;if(!cancelled&&!((e as Any).status))setError(tr('Не удалось обновить данные на устройстве.'));}
   }
  }
  void prepare();return()=>{cancelled=true;};
 },[user,choirs,doc?.id,online]);
 const baseRef=useRef<Any>(null);
 const [resolving,setResolving]=useState(false),[undelivered,setUndelivered]=useState<Any[]>([]);
 const signingOut=useRef(false),syncAgain=useRef(false);
 const docRef=useRef<Any>(null),queueRef=useRef<Any[]>([]),syncing=useRef(false),mutation=useRef(false);const inputRef=useRef<HTMLInputElement>(null);
 const state=doc?.state;
 const savedType=collectiveType(state);
 const access=doc?.access||accessFor(state||{},user,!!doc?.owner);
 const view=(section:string)=>(section!=='singing'||!!state&&savedType==='choir')&&(!doc||canView(access,section));
 const edit=(section:string)=>canEdit(access,section);
 const tabSections:Any={events:'attendance',members:'members',repertoire:'repertoire',singing:'singing',stats:'statistics'};
 const usesGroupTerms=savedType!=='choir'&&savedType!=='orchestra';
 const [selectedImport,setSelectedImport]=useState('');
 const [remoteStats,setRemoteStats]=useState<Any>(null);
 useEffect(()=>{if(doc&&!doc.owner&&tab==='assistants'){setTab('settings');return}if(!doc||!tabSections[tab]||view(tabSections[tab]))return;setTab(['events','repertoire','singing','members','stats'].find(t=>view(tabSections[t]))||'settings')},[doc,tab]);
 useEffect(()=>{if(!doc||doc.owner||!view('statistics')||tab!=='stats')return;let stale=false;setRemoteStats(null);api('choirs/'+doc.id+'/stats?from='+from+'&to='+to).then(r=>{if(!stale)setRemoteStats(r)}).catch(e=>{if(!stale)setError(e.message)});return()=>{stale=true}},[doc,tab,from,to]);
const dateNow=publicData?.today||today(state?.timezone||'Europe/Moscow');const publicMode=!!publicToken;
 const notify=(s:string)=>{setToast(s);setTimeout(()=>setToast(''),5000);};
 function stash(d:Any,u=user,persist=true){
  if(signingOut.current||currentAccount()!==u||deletedChoirs.current.has(d.id))return;
  const legacy=!persist&&d.owner&&!d.offlineBase;
  if(legacy)d=restoreLegacyBase(d,queueRef.current);
  if(d.owner&&baseRef.current?.id===d.id&&baseRef.current.revision>d.revision)d=baseRef.current;
  baseRef.current={...d,offlineBase:true};
  if((persist||legacy)&&d.owner)void writeOwnerDocument(u,d).catch(()=>{if(currentAccount()===u)setError(tr("Не удалось сохранить копию коллектива на устройстве."));});
  if(persist&&!d.owner)void removeOwnerDocument(u,d.id).catch(()=>setError(tr("Не удалось обновить данные на устройстве.")));
  d=projectOutbox(baseRef.current,queueRef.current,u);
  setCollectiveType(d.state);
  const previous=docRef.current;
  if(previous&&collectiveType(previous.state)!==collectiveType(d.state)){setVoice('');setRosterVoice('');}
  if(!previous||previous.id!==d.id||previous.state.timezone!==d.state.timezone){
   const now=today(d.state.timezone),before=previous?today(previous.state.timezone):'',changed=!previous||previous.id!==d.id;
   setMonth(current=>changed||current===before.slice(0,7)?now.slice(0,7):current);
   setFrom(current=>changed||current===before.slice(0,4)+'-01-01'?now.slice(0,4)+'-01-01':current);
   setTo(current=>changed||current===before?now:current);
  }
  docRef.current=d;setDoc(d);
 }
 function restoreQueue(u=user){const entries=readOutbox(localStorage,u);queueRef.current=entries;setQueue(entries);}
 function retainedChanges(u:string){
  return Object.keys(localStorage).filter(k=>k.startsWith(undeliveredPrefix(u))).flatMap(key=>{
   const raw=localStorage.getItem(key);
   return raw?[JSON.parse(raw)]:[];
  }).sort((a,b)=>a.at-b.at);
 }
 function retainRestricted(u:string,item:Any,conflict:Any){
  const key=undeliveredPrefix(u)+item.command.id;
  const previous=JSON.parse(localStorage.getItem(key)||'null');
  const changes=new Map<string,Any>((previous?.changes||[]).map((c:Any)=>[c.field,c]));
  for(const c of conflict.changes)changes.set(c.field,c);
  const retained={choirId:item.choirId,command:item.command,reason:conflict.reason,at:Date.now(),
   changes:[...changes.values()],groupName:choirsRef.current.find(c=>c.id===item.choirId)?.name||''};
  localStorage.setItem(key,JSON.stringify(retained));
  setUndelivered(retainedChanges(u));
 }
 function rememberList(list:Any[],u:string){
  choirsRef.current=list;setChoirs(list);
  // Only network responses use revisions to detect updates. Keep the index
  // compact, and let the open document work if browser storage is full.
  const summaries=list.filter(c=>c.owner===u).map(({id,name,owner})=>({id,name,owner}));
  try{localStorage.setItem('choir:list:'+u,JSON.stringify(summaries));}
  catch{setError(tr('Не удалось обновить данные на устройстве.'));}
 }
 function clearCollectiveCache(id:string,u:string,preservePending=true){
  if(!preservePending){
   clearEditorDrafts(u,id);
   for(const issue of retainedChanges(u))if(issue.choirId===id)localStorage.removeItem(undeliveredPrefix(u)+issue.command.id);
   setUndelivered(retainedChanges(u));
  }
  void removeOwnerDocument(u,id).catch(()=>setError(tr('Не удалось обновить данные на устройстве.')));
  sessionStorage.removeItem('choir:import-draft:'+u+':'+id);
  if(localStorage.getItem('choir:selected:'+u)===id)localStorage.removeItem('choir:selected:'+u);
  for(const item of readOutbox(localStorage,u))if(item.choirId===id){
   if(!preservePending){
    removeEntry(localStorage,u,item.command.id);
    void mirrorEntry(u,item);
   }else if(!item.unavailable){
    const retained={...item,conflict:null,unavailable:true,error:tr('Коллектив недоступен. Изменения сохранены на устройстве.')};
    storeEntry(localStorage,u,retained);
    void mirrorEntry(u,retained);
   }
  }
  restoreQueue(u);
 }
 function leaveDeletedCollective(id:string,u:string,announce=true,preservePending=true){
  if(currentAccount()!==u)return;
  const firstRemoval=!deletedChoirs.current.has(id);
  deletedChoirs.current.add(id);
  clearCollectiveCache(id,u,preservePending);
  const list=choirsRef.current.filter(c=>c.id!==id);
  choirsRef.current=list;setChoirs(list);
  const listKey='choir:list:'+u,storedList:Any[]=JSON.parse(localStorage.getItem(listKey)||'[]');
  if(storedList.some(c=>c.id===id))localStorage.setItem(listKey,JSON.stringify(storedList.filter(c=>c.id!==id)));
  if(announce&&firstRemoval){
   const key='choir:deleted:'+u;
   try{localStorage.setItem(key,id);localStorage.removeItem(key);}catch{/* Other tabs also reconcile their group list on focus. */}
  }
  const url=new URL(location.href);
  if(url.searchParams.get('choir')===id){
   for(const key of ['choir','import','tab'])url.searchParams.delete(key);
   history.replaceState(null,'',url);
  }
  window.dispatchEvent(new Event('choir-import-read'));
  if((docRef.current?.id||requestedChoir.current)!==id)return;
  requestedChoir.current='';++loadRequest.current;docRef.current=null;setDoc(null);setDialog(null);setRemoteStats(null);setSelectedImport('');
  setCollectiveType('choir');setTab('settings');
  if(list.length)void load(list[0].id,u).catch(e=>setError(e.message));
 }
 async function reloadList(u=user){
  const request=++listRequest.current,r=await api('choirs');
  if(signingOut.current||currentAccount()!==u)return [];
  if(request!==listRequest.current)return choirsRef.current;
  const list=r.choirs.filter((c:Any)=>!deletedChoirs.current.has(c.id));
  const available=new Set(list.map((c:Any)=>c.id));
  rememberList(list,u);
  // A group can also be deleted on another device while this browser is offline.
  const draftPrefix='choir:import-draft:'+u+':';
  const ownedIds=await listOwnerDocumentIds(u);
  if(currentAccount()!==u||request!==listRequest.current)return choirsRef.current;
  if(docRef.current?.owner)ownedIds.push(docRef.current.id);
  for(const id of new Set(ownedIds))if(!available.has(id))leaveDeletedCollective(id,u);
  const draftIds=Object.keys(sessionStorage).filter(k=>k.startsWith(draftPrefix)).map(k=>k.slice(draftPrefix.length));
  for(const id of new Set([...draftIds,...queueRef.current.map(item=>item.choirId)]))if(!available.has(id))clearCollectiveCache(id,u);
  return list;
 }
 async function load(id:string,u=user,tryNetwork=navigator.onLine){
  if(docRef.current&&!docRef.current.owner&&(repertoireDirty||singingDirty)&&id!==docRef.current.id&&!window.confirm(tr("В репертуаре есть несохранённые изменения. Перейти в другой хор без сохранения?")))return;
  requestedChoir.current=id;const request=++loadRequest.current;
  setDoc(null);docRef.current=null;setDialog(null);setRemoteStats(null);setError('');setSelectedImport('');setSelected('');setQuery('');setVoice('');setRosterVoice('');
  try{localStorage.setItem('choir:selected:'+u,id);}catch{setError(tr('Не удалось обновить данные на устройстве.'));}
  if(tryNetwork){
   try {
    const d=await api('choirs/'+id);
    if(signingOut.current||request!==loadRequest.current||currentAccount()!==u)return;
    if(d.owner){
     try{await writeOwnerDocument(u,d);}catch{setError(tr('Не удалось сохранить копию коллектива на устройстве.'));}
    }
    if(request===loadRequest.current){setOnline(true);stash({...d,offlineBase:true},u,!d.owner);}
    return;
   }
   catch(e){if(!connectionFailure(e))throw e;if(request===loadRequest.current)setOnline(false);}
  }
  if(signingOut.current||request!==loadRequest.current||currentAccount()!==u)return;
  const entry=choirsRef.current.find(c=>c.id===id);
  if(entry?.owner!==u)throw new Error(tr("Для проверки прав помощника нужен интернет."));
  const saved=await readOwnerDocument(u,id);
  if(signingOut.current||request!==loadRequest.current||currentAccount()!==u)return;
  if(!saved)throw new Error(tr("Откройте этот коллектив с интернетом, чтобы сохранить его для работы офлайн."));
  stash(saved,u,false);
 }
 async function loadPublic(token:string,f=from,t=to){const request=++publicRequest.current;setPublicLoading(true);setError('');try{if(f)date(f);if(t)date(t);if(f&&t&&f>t)throw new Error(tr("Начало периода должно быть раньше конца."));const params=new URLSearchParams();if(f)params.set('from',f);if(t)params.set('to',t);const result=await api('public/'+encodeURIComponent(token)+'?'+params);if(request===publicRequest.current){setCollectiveType(result);setPublicData(result);setFrom(result.stats.from);setTo(result.stats.to);}}catch(e:Any){if(request===publicRequest.current){setPublicData(null);setError(e.message);}}finally{if(request===publicRequest.current)setPublicLoading(false);}}
 useEffect(()=>{
 const now=today(deviceTimezone()||DEFAULT_TIMEZONE);setMonth(now.slice(0,7));setFrom(now.slice(0,4)+'-01-01');setTo(now);setOnline(navigator.onLine);
 const url=new URL(location.href),token=url.searchParams.get('share');
 let initialFrom='',initialTo='';
 if(token){try{initialFrom=url.searchParams.get('from')||'';initialTo=url.searchParams.get('to')||'';if(initialFrom)date(initialFrom);if(initialTo)date(initialTo);}catch{initialFrom='';initialTo='';}}
 const onOnline=()=>setOnline(true),onOffline=()=>setOnline(false);
 window.addEventListener('online',onOnline);window.addEventListener('offline',onOffline);
 if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
 if(navigator.storage?.persist&&navigator.permissions){
  void navigator.permissions.query({name:'persistent-storage' as PermissionName})
   .then(permission=>permission.state==='granted'&&navigator.storage.persist()).catch(()=>{});
 }
 (async()=>{try{
  if(token){setPublicToken(token);await loadPublic(token,initialFrom,initialTo);return;}
  let u='',connected=navigator.onLine;
  if(connected){
   try{const identity=await api('me');u=identity.id;rememberLanguage(identity.language||'ru',u);}
   catch(e:Any){if(e.status===401){localStorage.removeItem('choir:last-user');return;}if(!connectionFailure(e))throw e;connected=false;setOnline(false);}
  }
  if(!connected){u=lastOfflineAccount();if(u)rememberLanguage(localStorage.getItem('choir:language:'+u)||'ru',u);}
  if(!u)return;
  setAccountScope(u);setUser(u);
  try{localStorage.setItem('choir:last-user',u);}catch{
   localStorage.removeItem('choir:last-user');setError(tr('Не удалось обновить данные на устройстве.'));
  }
  restoreQueue(u);setUndelivered(retainedChanges(u));
  let list;
  if(connected){try{list=await reloadList(u);}catch(e){if(!connectionFailure(e))throw e;connected=false;setOnline(false);}}
  list??=JSON.parse(localStorage.getItem('choir:list:'+u)||'[]').filter((c:Any)=>c.owner===u);
  choirsRef.current=list;setChoirs(list);
  const current=url.searchParams.get('choir')||localStorage.getItem('choir:selected:'+u);if(list.length)await load(list.some((c:Any)=>c.id===current)?current:list[0].id,u,connected);if(url.searchParams.get('tab')==='assistants')showTab('assistants');if(url.searchParams.get('tab')==='imports'){setTab('imports');setSelectedImport(url.searchParams.get('import')||'');}
  const invite=url.searchParams.get('invite');if(invite&&navigator.onLine){setDialog({type:'join',token:invite});}
 }catch(e:Any){setError(e.message);}finally{setReady(true);}})();
 return()=>{window.removeEventListener('online',onOnline);window.removeEventListener('offline',onOffline)};
 // Initialization runs once; subsequent data refreshes are explicit.
 },[]);
 useEffect(()=>{
  if(!user||publicToken)return;
  const reset=()=>{
   if(signingOut.current)return;
   ++loadRequest.current;docRef.current=null;queueRef.current=[];
   setCollectiveType('choir');setDoc(null);setChoirs([]);setDialog(null);setQueue([]);setRemoteStats(null);setUser('');
   if(localStorage.getItem('choir:last-user')===user)localStorage.removeItem('choir:last-user');
   location.reload();
  };
  if(currentAccount()!==user){reset();return;}
  const storage=(e:StorageEvent)=>{
   if(e.key===null||(e.key==='choir:last-user'&&e.newValue!==user)){endAccountSession();return;}
   if(e.key?.startsWith(undeliveredPrefix(user)))setUndelivered(retainedChanges(user));
   if(e.storageArea===localStorage&&e.key==='choir:deleted:'+user&&e.newValue){
    leaveDeletedCollective(e.newValue,user,false);
   }
  };
  const verify=()=>{if(signingOut.current)return;if(!matchesOfflineAccount(user)){endAccountSession();return;}if(navigator.onLine)void reloadList(user).then(list=>{
   if(currentAccount()!==user)return;
   setOnline(true);
   const current=docRef.current;
   if(!current&&list.length){
    const row=list.find((group:Any)=>group.id===requestedChoir.current)||list[0];
    void load(row.id,user).catch(e=>setError(e.message));
   }
   if(current&&!current.owner&&!list.some((c:Any)=>c.id===current.id)){
    ++loadRequest.current;docRef.current=null;setDoc(null);setDialog(null);setRemoteStats(null);setError(tr('Доступ к коллективу отозван.'));
   }
  }).catch(e=>{if(connectionFailure(e))setOnline(false);})};
  const visible=()=>{if(document.visibilityState==='visible')verify()};
  window.addEventListener('choir-session-ended',reset);window.addEventListener('storage',storage);
  window.addEventListener('focus',verify);window.addEventListener('online',verify);document.addEventListener('visibilitychange',visible);
  const timer=setInterval(verify,30000);
  return()=>{clearInterval(timer);window.removeEventListener('choir-session-ended',reset);window.removeEventListener('storage',storage);window.removeEventListener('focus',verify);window.removeEventListener('online',verify);document.removeEventListener('visibilitychange',visible)};
 },[user,publicToken]);
 async function send(id:string,cmd:Any,item?:Any){
  for(let attempt=0;attempt<3;attempt++){
   const fresh=await api('choirs/'+id);
   let next=cmd;
   if(item){
    if(!fresh.owner)throw Object.assign(new Error(tr("Доступ к коллективу отозван.")),{status:403,snapshot:fresh});
    for(;;){
     try{next=prepareEntry(item,fresh,user).command;break;}
     catch(e:Any){
      e.snapshot=fresh;
      if(!e.conflict?.localUnavailable)throw e;
      // Save the rejected input separately before accepting the only valid
      // server value. Independent cells in the same edit can still be sent.
      const resolved=resolveEntry({...item,conflict:e.conflict},'server');
      if(JSON.stringify(resolved.decisions)===JSON.stringify(item.decisions)){
       throw Object.assign(Error(e.conflict.reason),{status:422,snapshot:fresh});
      }
      retainRestricted(user,item,e.conflict);
      item=resolved;
      await persistChoice(user,item);
     }
    }
    if(!next)return fresh;
    if(item.edit&&!Number.isSafeInteger(item.attemptedRevision)){
     // A timeout can hide a successful POST. Mark its earliest possible
     // revision before sending so a receipt that aged out is never replayed blindly.
     item.attemptedRevision=fresh.revision;
     storeEntry(localStorage,user,item);
     await mirrorEntry(user,item);
    }
   }
   try{
    await api('choirs/'+id+'/command',{...next,revision:fresh.revision});
    return;
   }catch(e:Any){if(!e.retry||attempt===2)throw e;}
  }
 }
 function withChoirLock(u:string,id:string,work:()=>Promise<void>){
  return navigator.locks?navigator.locks.request(outboxPrefix(u)+id,work):work();
 }
 // localStorage is the synchronous journal. Its IndexedDB mirror lets a service
 // worker continue delivery on browsers that support one-shot Background Sync.
 async function mirrorEntry(u:string,item:Any){
  const update=async()=>{
   const current=readOutbox(localStorage,u).find(q=>q.command.id===item.command.id);
   if(current)await queueBackgroundEntry(u,current);
   else await forgetBackgroundEntry(u,item.command.id);
  };
  // Mirroring only serializes writes for this command. An earlier command's
  // slow network request must never delay saving a new edit to the device.
  if(navigator.locks)await navigator.locks.request(outboxPrefix(u)+'mirror:'+item.command.id,update);
  else await update();
 }
 async function persistChoice(u:string,resolved:Any){
  storeEntry(localStorage,u,resolved);
  await mirrorEntry(u,resolved);
  if(resolved.followingDecisions?.length){
   const affected=new Set(resolved.followingDecisions.map((step:Any)=>step.id));
   for(const child of readOutbox(localStorage,u))if(affected.has(child.command.id))await mirrorEntry(u,child);
  }
  restoreQueue(u);
 }
 async function deliver(item:Any){
  const u=user,id=item.choirId;
  await withChoirLock(u,id,async()=>{
   if(currentAccount()!==u||signingOut.current||deletedChoirs.current.has(id))return;
   // Another tab may have acknowledged the item or answered its conflict.
   const first=readOutbox(localStorage,u).find(q=>q.choirId===id&&(q.command.id===item.command.id||!q.unavailable));
   if(!first||first.command.id!==item.command.id)return;
   try{
    const mirror=await readBackgroundEntry(u,first.command.id).catch(()=>null);
    const attempted=mirror?.item?.attemptedRevision;
    if(Number.isSafeInteger(attempted)&&!Number.isSafeInteger(first.attemptedRevision)){
     first.attemptedRevision=attempted;
     storeEntry(localStorage,u,first);
    }
    const receipt=mirror?.delivered?null:await send(id,first.command,first);
    const fresh=receipt||await api('choirs/'+id);
    if(currentAccount()!==u||signingOut.current||deletedChoirs.current.has(id))return;
    if(fresh.owner)await writeOwnerDocument(u,fresh);
    else await removeOwnerDocument(u,id);
    if(currentAccount()!==u||signingOut.current||deletedChoirs.current.has(id))return;
    // If the browser closes before this point, its journal still replays safely.
    removeEntry(localStorage,u,first.command.id);
    restoreQueue(u);
    if(docRef.current?.id===id)stash({...fresh,offlineBase:true},u,false);
    await mirrorEntry(u,first);
   }catch(e:Any){
    if(currentAccount()!==u||signingOut.current||deletedChoirs.current.has(id))return;
    if(!e.conflict&&(!e.status||e.retry||e.status===401||e.status===408||e.status===429||e.status>=500))throw e;
    // Preserve definitive rejections. Only concurrent data edits ask for a
    // choice. Rights are checked again against the server on future attempts.
    const pending=readOutbox(localStorage,u),current=pending.find(q=>q.command.id===first.command.id);
    if(!current)return;
    const conflict=e.conflict?foldConflict(current,e.conflict,e.snapshot,pending,u):null;
    const retained={...current,error:e.message,conflict,unavailable:!conflict};
    if(conflict?.automatic){
     await persistChoice(u,resolveEntry(retained,'server'));
     syncAgain.current=true;
     return;
    }
    if(first.error===retained.error&&first.unavailable===retained.unavailable&&JSON.stringify(first.conflict)===JSON.stringify(retained.conflict))return;
    if(e.status===403||e.status===404)await removeOwnerDocument(u,id);
    else if(e.snapshot)await writeOwnerDocument(u,e.snapshot);
    if(currentAccount()!==u||signingOut.current)return;
    storeEntry(localStorage,u,retained);
    await mirrorEntry(u,retained);
    restoreQueue(u);
    if(docRef.current?.id===id&&baseRef.current?.id===id)stash(e.snapshot||baseRef.current,u,false);
    if(!e.conflict)setError(tr(e.message));
    if(e.status===403||e.status===404)void reloadList(u).catch(()=>{});
   }
  });
 }
 async function synchronize(){
  if(mutation.current||signingOut.current||!user||currentAccount()!==user||!navigator.onLine)return;
  if(syncing.current){syncAgain.current=true;return;}
  if(!matchesOfflineAccount(user)){endAccountSession();return;}
  syncing.current=true;
  try{
   const attempted=new Set<string>();
   let sent=false;
   while(currentAccount()===user&&navigator.onLine){
    // A conflict pauses just its own group. Reread after each delivery so
    // changes appended in this or another tab are picked up in the same pass.
    const groups=new Set<string>();
    const item=readOutbox(localStorage,user).find(q=>{
     if(groups.has(q.choirId)||deletedChoirs.current.has(q.choirId))return false;
     if(q.unavailable&&attempted.has(q.command.id))return false;
     groups.add(q.choirId);
     return !attempted.has(q.command.id);
    });
    if(!item)break;
    attempted.add(item.command.id);
    await deliver(item);
    if(!readOutbox(localStorage,user).some(q=>q.command.id===item.command.id))sent=true;
   }
   if(sent&&currentAccount()===user){setOnline(true);void reloadList(user).catch(()=>{});}
  }catch(e:Any){
   if(currentAccount()!==user)return;
   if(connectionFailure(e))setOnline(false);
   else if(!e.retry&&e.status!==429)setError(e.message);
  }finally{
   syncing.current=false;
   if(syncAgain.current){syncAgain.current=false;void synchronize();}
  }
 }
 useEffect(()=>{
  if(!user||!ready)return;
  let active=true,recovering=false;
  async function retry(){
   if(!active||recovering||currentAccount()!==user||signingOut.current)return;
   recovering=true;
   try{
    await recoverEditorDrafts(user,async(choirId,commandId,type,payload)=>{
     if(!choirsRef.current.some(c=>c.id===choirId&&c.owner===user))return false;
     let restored=false;
     await withChoirLock(user,choirId,async()=>{
      try{
       let base=baseRef.current?.id===choirId?baseRef.current:await readOwnerDocument(user,choirId);
       if(!base&&navigator.onLine){
        const fresh=await api('choirs/'+choirId);
        base={...fresh,offlineBase:true};
       }
       if(!active||currentAccount()!==user||signingOut.current||!base?.owner||deletedChoirs.current.has(choirId))return;
       if(!base.offlineBase)base=restoreLegacyBase(base,readOutbox(localStorage,user));
       const item=appendLocal(base,{id:commandId,type,payload});
       if(item)await mirrorEntry(user,item);
       restored=true;
      }catch{/* An unfinished or currently invalid draft stays in its editor. */}
     });
     return restored;
    });
   }catch(e:Any){if(active&&currentAccount()===user)setError(tr(e.message));}
   finally{
    recovering=false;
    if(active)void synchronize();
   }
  }
  const visible=()=>{if(document.visibilityState==='visible')retry();};
  const worker=(e:MessageEvent)=>{if(e.data?.type==='CHOIR_OUTBOX_WAKE')retry();};
  // Bring queues created by older releases into the background worker's journal.
  void (async()=>{
   for(const item of readOutbox(localStorage,user)){
    if(!active||currentAccount()!==user)return;
    await mirrorEntry(user,item);
   }
   void retry();
  })().catch(()=>retry());
  const timer=setInterval(retry,15000);
  window.addEventListener('online',retry);window.addEventListener('focus',retry);window.addEventListener('pageshow',retry);
  document.addEventListener('visibilitychange',visible);navigator.serviceWorker?.addEventListener('message',worker);
  return()=>{active=false;clearInterval(timer);window.removeEventListener('online',retry);window.removeEventListener('focus',retry);
   window.removeEventListener('pageshow',retry);document.removeEventListener('visibilitychange',visible);navigator.serviceWorker?.removeEventListener('message',worker);};
 },[user,ready]);
 useEffect(()=>{
  if(!user)return;
  const changed=async(e:StorageEvent)=>{
   if(!e.key?.startsWith(outboxPrefix(user))||currentAccount()!==user)return;
   restoreQueue(user);
   const id=docRef.current?.id;
   if(id){
    const latest=await readOwnerDocument(user,id);
    if(docRef.current?.id===id&&currentAccount()===user){
     if(latest)stash(latest,user,false);
     else if(baseRef.current?.id===id)stash(baseRef.current,user,false);
    }
   }
   if(e.newValue&&!JSON.parse(e.newValue).error)void synchronize();
  };
  window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);
 },[user]);
 function appendLocal(base:Any,cmd:Any,displayed?:Any){
  const pending=readOutbox(localStorage,user);
  if(base.state.applied.includes(cmd.id)||pending.some(item=>item.command.id===cmd.id))return null;
  const shown=displayed||projectOutbox(base,pending,user);
  const item=createEntry(shown,cmd,pending,user);
  storeEntry(localStorage,user,item);
  restoreQueue(user);
  if(docRef.current?.id===base.id&&baseRef.current?.id===base.id)stash(baseRef.current,user,false);
  return item;
 }
 async function command(type:string,payload:Any,sourceId?:string){
  if(mutation.current)return false;
  const current=docRef.current;
  if(!current||currentAccount()!==user||signingOut.current)return false;
  if(!matchesOfflineAccount(user)){endAccountSession();return false;}
  if(!commandAllowed({...current.state,editorPermissions:{[user]:current.access||accessFor(current.state,user,current.owner)}},type,payload,user,current.owner)){
   setError(tr("Нет права редактирования этого раздела."));return false;
  }
  let commandId=uid();
  if(current.owner&&!sourceId&&['repertoireSave','singingSave'].includes(type)&&payload._editorCommandId){
   const {_editorCommandId,...editable}=payload;
   commandId=_editorCommandId;payload=editable;
  }
  const cmd={id:commandId,type,payload};setError('');
  if(current.owner&&!sourceId&&offlineTypes.has(type)){
   try{
    // This write and projection precede the first await, including on pagehide.
    const item=appendLocal(baseRef.current,cmd,current);
    if(item)await mirrorEntry(user,item);
    if(navigator.onLine)void synchronize();
    return true;
   }catch(e:Any){setError(e.name==='QuotaExceededError'?tr("Хранилище устройства заполнено. Изменение не сохранено."):tr(e.message));return false;}
  }
  mutation.current=true;setBusy(true);
  try{
   if(!navigator.onLine)throw Error(tr(current.owner?"Для этого действия нужен интернет.":"Для проверки прав помощника нужен интернет."));
   if(queueRef.current.some(q=>q.choirId===(sourceId||current.id)))throw Error(tr("Дождитесь отправки сохранённых изменений."));
   await send(sourceId||current.id,cmd);
   const fresh=await api('choirs/'+current.id);
   if(docRef.current?.id===current.id)stash(fresh);
   if(type==='settings')await reloadList();
   return true;
  }catch(e:Any){
   if(currentAccount()!==user)return false;
   if(e.status&&navigator.onLine){
    const fresh=await api('choirs/'+current.id).catch(()=>null);
    if(fresh&&docRef.current?.id===current.id)stash(fresh);
   }
   setError(tr(e.message));return false;
  }finally{mutation.current=false;setBusy(false)}
 }
 const conflict=queue.find(q=>q.conflict&&!q.conflict.localUnavailable);
 async function chooseVersion(choice:'local'|'server'){
  if(!conflict||resolving)return;
  setResolving(true);
  try{
   await withChoirLock(user,conflict.choirId,async()=>{
    if(currentAccount()!==user)return;
    const current=readOutbox(localStorage,user).find(q=>q.command.id===conflict.command.id);
    if(current?.conflict&&JSON.stringify(current.conflict)===JSON.stringify(conflict.conflict)){
     await persistChoice(user,resolveEntry(current,choice));
    }
    restoreQueue(user);
    if(docRef.current?.id===conflict.choirId&&baseRef.current?.id===conflict.choirId)stash(baseRef.current,user,false);
   });
   await synchronize();
  }catch(e:Any){if(currentAccount()===user)setError(tr(e.message));}
  finally{setResolving(false);}
 }
 // The list includes lightweight revisions. Refresh the active owner's document
 // after another device saves, without replacing input in an open form.
 useEffect(()=>{
  if(!online||!doc?.owner||tab==='settings'||busy||dialog||repertoireDirty||singingDirty||queue.some(q=>q.choirId===doc.id))return;
  const row=choirs.find(group=>group.id===doc.id);
  if(!row||!Number.isSafeInteger(row.revision)||row.revision<=doc.revision)return;
  let active=true;
  void api('choirs/'+doc.id).then(fresh=>{
   if(active&&currentAccount()===user&&docRef.current?.id===doc.id&&!mutation.current&&!syncing.current)stash(fresh);
  }).catch(e=>{if(active&&connectionFailure(e))setOnline(false);});
  return()=>{active=false;};
 },[online,doc?.id,doc?.owner,doc?.revision,choirs,tab,busy,dialog,repertoireDirty,singingDirty,queue.length,user]);
 useEffect(()=>{if(!doc||doc.owner)return;const refresh=()=>{if(!navigator.onLine||mutation.current||syncing.current||repertoireDirty||singingDirty)return;api('choirs/'+doc.id).then(d=>{if(docRef.current?.id===doc.id)stash(d)}).catch(e=>{if(e.status===403&&docRef.current?.id===doc.id){setDoc(null);docRef.current=null;setDialog(null);setError(tr("Доступ к коллективу отозван."));void reloadList();}})};const timer=setInterval(refresh,30000);window.addEventListener('focus',refresh);return()=>{clearInterval(timer);window.removeEventListener('focus',refresh)}},[doc?.id,doc?.owner,repertoireDirty,singingDirty]);
 const safe=(fn:()=>Promise<unknown>)=>fn().catch((e:Any)=>setError(e.message));
 let events:Any[]=[];if(state&&month){const [a,b]=monthBounds(month);events=calendar(state,a,b);}const event=events.find((e:Any)=>e.id===selected)||events.find((e:Any)=>e.date===dateNow)||events.find((e:Any)=>e.date>=dateNow)||events.at(-1);
 const expectedMembers=state&&event?state.members.filter((m:Any)=>markable(m,event,dateNow)):[];
 const {voiceOptions,voiceCounts}=useMemo(()=>{
  const counts=new Map<string,number>(),labels=new Map<string,string>();
  for(const member of state?.members||[]){
   const key=voiceKey(member.voice);
   if(!key)continue;
   if(!labels.has(key))labels.set(key,member.voice);
   if(phase(member,dateNow)?.status==='active')counts.set(key,(counts.get(key)||0)+1);
  }
  const options=usesGroupTerms?[...labels.values()].sort((a,b)=>a.localeCompare(b,uiLocale())):VOICES;
  return {voiceOptions:options,voiceCounts:counts};
 },[state?.members,dateNow,usesGroupTerms,language]);
 const selectedVoice=voiceOptions.includes(voice)?voice:'';
 const selectedRosterVoice=voiceOptions.includes(rosterVoice)?rosterVoice:'';
 const members=expectedMembers.filter((m:Any)=>!selectedVoice||voiceKey(m.voice)===voiceKey(selectedVoice));
 const activeMembers=state?state.members.filter((m:Any)=>phase(m,dateNow)?.status==='active'):[];
 const pausedCount=state?state.members.filter((m:Any)=>phase(m,dateNow)?.status==='paused').length:0;
 const trialCount=activeMembers.filter((m:Any)=>phase(m,dateNow)?.level==='trial').length;
 const eventMarks=state&&event?(state.marks[event.id]||{}):{};const known=expectedMembers.filter((m:Any)=>eventMarks[m.id]).length;const present=expectedMembers.filter((m:Any)=>eventMarks[m.id]?.[0]==='present').length;
 const canMark=edit('attendance')&&event&&event.status!=='cancelled'&&event.date<=dateNow;
 const privateStats=useMemo(()=>{if(!state||!from||!to)return null;try{return statistics(state,from,to)}catch{return null}},[state,from,to]);
 const privateAnalytics=useMemo(()=>tab==='stats'&&state&&privateStats?choirAnalytics(state,privateStats):null,[tab,state,privateStats]);
 const stats=publicMode?publicData?.stats:doc?.owner?privateStats:remoteStats;
 const rosterMembers=state?.members.filter((m:Any)=>m.name.toLocaleLowerCase(uiLocale()).includes(query.trim().toLocaleLowerCase(uiLocale()))&&(!selectedRosterVoice||voiceKey(m.voice)===voiceKey(selectedRosterVoice))&&(showArchived||phase(m,dateNow)?.status!=='left'))||[];
 if(tab==='members'){
  const collator=new Intl.Collator(uiLocale(),{sensitivity:'accent'});
  rosterMembers.sort((a:Any,b:Any)=>collator.compare(a.name,b.name));
 }
 const firstDate=state?[{date:doc.availableFrom||dateNow},...state.events.filter((e:Any)=>!e.deleted),...(state.repertoire?.meetings||[]),...(state.singing?.days||[])].reduce((a:string,e:Any)=>e.date<a?e.date:a,dateNow):dateNow;
 const reportFirstDate=publicMode?(publicData?.availableFrom||dateNow):firstDate;
 const firstYear=Number(reportFirstDate.slice(0,4));
 const years=Array.from({length:Math.max(1,Number(dateNow.slice(0,4))-firstYear+1)},(_,i)=>String(Number(dateNow.slice(0,4))-i));
 function selectPeriod(f:string,t:string){setFrom(f);setTo(t);if(publicMode)loadPublic(publicToken,f,t);}
 const shareView=state&&<ShareStatistics share={state.share} busy={busy} from={from} to={to} command={command} notify={notify}/>;
 async function saveSettings(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();
  const fields=new FormData(e.currentTarget);
  const chosen=fields.get('collectiveType');
  if(singingDirty&&chosen!==savedType){
   setError(tr("Сначала сохраните изменения во вкладке «Общее пение»."));
   return;
  }
  const changed=chosen!==savedType?{collectiveType:chosen,beforeCollectiveType:savedType}:{};
  if(await command('settings',{name:fields.get('name'),timezone:fields.get('timezone'),lateEnabled:fields.get('lateEnabled')==='on',...changed}))notify(tr("Настройки сохранены"));
 }
 function selectMonth(delta:number){const d=new Date(month+'-15T12:00:00');d.setMonth(d.getMonth()+delta);setMonth(d.toLocaleDateString('en-CA').slice(0,7));setSelected('');}
 async function mark(m:Any,value:Any){if(!event)return;await command('marks',{eventId:event.id,changes:[{memberId:m.id,before:eventMarks[m.id]||null,value}]});}
 async function logout(){
  if(signingOut.current)return;
  signingOut.current=true;
  if((window as any).CHOIR_LOCAL){
   try{
    if(navigator.onLine&&online){
     const response=await accountFetch('/auth/logout',{method:'POST',signal:AbortSignal.timeout(3000)});
     if(!response.ok)throw Object.assign(Error(tr("Не удалось выйти. Повторите попытку.")),{status:response.status});
    }else if(!markOfflineSignout(user))throw Error(tr("Не удалось выйти. Повторите попытку."));
   }catch(e:Any){
    if(!connectionFailure(e)||!markOfflineSignout(user)){
     signingOut.current=false;
     if(currentAccount()!==user||!matchesOfflineAccount(user))location.reload();
     else setError(e.message);
     return;
    }
   }
  }
  try{await clearOwnerDocuments()}catch{setError(tr("Не удалось обновить данные на устройстве."));}
  // A different account, or an edit submitted in another tab while signing
  // out, may still have unsent commands. Only its own login can replay them.
  for(const storage of [localStorage,sessionStorage]){
   for(const key of Object.keys(storage)){
    if(!key.startsWith('choir:')||key.startsWith('choir:outbox:')||key.startsWith('choir:queue:')||key.startsWith('choir:editor-draft:')||key.startsWith('choir:undelivered:'))continue;
    if(key.startsWith('choir:support-draft:')&&!key.startsWith(supportDraftPrefix(user)))continue;
    if(key.startsWith('choir:support-cursor:')&&key!==supportCursorKey(user))continue;
    storage.removeItem(key);
   }
  }
  endAccountSession();
  if((window as any).CHOIR_LOCAL)location.reload();
  else location.href='/signout-with-chatgpt?return_to=%2F';
 }
 function openImport(file:File){file.text().then(raw=>{if(raw.length>1700000)throw new Error(tr("Файл слишком большой"));const parsed=JSON.parse(raw);validateImport(parsed);setDialog({type:'import',data:parsed});}).catch(e=>setError(e.message));}
 async function deleteCollective(id:string,revision:number,name:string){
  if(!navigator.onLine||mutation.current||syncing.current||queueRef.current.some(q=>q.choirId===id)||!docRef.current?.owner||docRef.current.id!==id)return;
  mutation.current=true;setBusy(true);setError('');
  try{
   await api('choirs/'+id,{revision,confirmed:true},'DELETE');
   leaveDeletedCollective(id,user,true,false);
   notify(tr("Коллектив «{0}» удалён.",[name]));
  }catch(e:Any){
   if(currentAccount()!==user)return;
   if(e.status===404){leaveDeletedCollective(id,user);setError(e.message);return;}
   if(e.status===409&&docRef.current?.id===id){
    try{const fresh=await api('choirs/'+id);if(docRef.current?.id===id)stash(fresh)}catch{}
   }
   setError(e.message);
  }finally{mutation.current=false;setBusy(false)}
 }
 async function deleteRosterMember(){
  const member=dialog.member;
  if(!window.confirm(tr("Удалить участника «{0}»? Его история участия и отметки посещаемости будут удалены безвозвратно.",[member.name])))return;
  const ok=await command('memberDelete',{memberId:member.id,before:memberDeletionSnapshot(state,member)});
  if(ok){setDialog(null);notify(tr("Участник удалён"));}
 }
 async function submit(e:React.FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;const values=Object.fromEntries(new FormData(e.currentTarget).entries());if(typeof values.voice==='string')values.voice=dialog.member&&values.voice===voiceLabel(dialog.member.voice)?dialog.member.voice:canonicalVoice(values.voice);let ok=false;switch(dialog.type){
 case 'create':setBusy(true);try{const r=await api('choirs',{name:values.name,timezone:values.timezone,collectiveType:values.collectiveType});await reloadList();await load(r.id);setTab('settings');ok=true;}catch(e:Any){setError(e.message)}finally{setBusy(false)}break;
 case 'schedule':ok=await command('schedule',{...values,weekdays:[values.weekday,values.secondWeekday].filter(v=>v!==''&&v!==undefined).map(Number)});break;
 case 'member':ok=await command('member',values);break;
 case 'phase':ok=await command('phase',{...values,memberId:dialog.member.id});break;
 case 'memberEdit':{
  const beforeContacts:Record<string,string>={};
  for(const field of ['phone','birthday']){
   const previous=dialog.member[field]||'';
   if(values[field]===previous)delete values[field];
   else beforeContacts[field]=previous;
  }
  ok=await command('memberEdit',{...values,beforeContacts,memberId:dialog.member.id});break;
 }
 case 'event':{
  const eventId=uid();
  const automaticTitle=usesGroupTerms&&dialog.eventTitle===undefined?{systemTitle:defaultEventTitle(values.kind)}:{};
  ok=await command('event',{...values,eventId,...automaticTitle});if(ok){setMonth(String(values.date).slice(0,7));setSelected(eventId);setQuery('');setVoice('');focusAttendance.current=true;}break;}
 case 'deleteEvent':ok=await command('eventDelete',{eventId:dialog.event.id,before:dialog.before});if(ok){setSelected('');notify(tr("Мероприятие удалено"));}break;
 case 'cancel':ok=await command('eventStatus',{eventId:dialog.event.id,status:'cancelled',reason:values.reason});break;
 case 'late':ok=await command('marks',{eventId:dialog.event.id,changes:[{memberId:dialog.member.id,before:dialog.before,value:['present',true,values.minutes===''?null:Number(values.minutes)]}]});break;
 case 'close':ok=await command('eventStatus',{eventId:dialog.event.id,status:'held'});break;
 case 'bulk':ok=await command('marks',{eventId:dialog.event.id,changes:dialog.changes});if(ok)notify(tr("Отмечено: ")+dialog.changes.length);break;
 case 'import':ok=await command('import',{data:dialog.data});break;
 case 'join':setBusy(true);try{const r=await api('join',{token:dialog.token});await reloadList();await load(r.id);history.replaceState(null,'','/');ok=true;}catch(e:Any){setError(e.message)}finally{setBusy(false)}break;
 }if(ok)setDialog(null);}
 const brand=<div className="brand"><div className="brand-icon"><Music2 size={24}/></div><div><strong>{tr("Созвучие")}</strong><span>{tr("Жизнь вашего хора")}</span></div></div>;
 const errorBox=error&&<div className="alert" role="alert">{tr(error)}<button aria-label={tr("Закрыть сообщение")} onClick={()=>setError('')}><X size={18}/></button></div>;
 const period=<><div className="period-presets"><button onClick={()=>selectPeriod(dateNow.slice(0,7)+'-01',dateNow)}>{tr("Этот месяц")}</button>{years.map(y=><button key={y} aria-pressed={from===y+'-01-01'&&to===(y===dateNow.slice(0,4)?dateNow:y+'-12-31')} onClick={()=>selectPeriod(y+'-01-01',y===dateNow.slice(0,4)?dateNow:y+'-12-31')}>{y}</button>)}<button onClick={()=>selectPeriod(reportFirstDate,dateNow)}>{tr("Вся история")}</button></div><div className="period"><Field label={tr("С")}><input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></Field><Field label={tr("По")}><input type="date" value={to} onChange={e=>setTo(e.target.value)}/></Field>{publicMode&&<button disabled={publicLoading||!from||!to||from>to} onClick={()=>loadPublic(publicToken)}>{publicLoading?tr("Загрузка…"):tr("Показать")}</button>}</div></>;
 const statisticsView=publicLoading?<p className="hint" role="status">{tr("Загружаем отчёт…")}</p>:publicMode&&stats&&(stats.from!==from||stats.to!==to)?<p className="hint">{tr("Нажмите «Показать», чтобы применить выбранный период.")}</p>:stats&&<StatisticsReport key={(doc?.id||publicToken)+String(publicData?.names)} stats={stats} analytics={publicMode?stats.analytics:doc?.owner?privateAnalytics:stats.analytics} names={!publicMode||publicData?.names} lateEnabled={!!(state?.lateEnabled||publicData?.lateEnabled)}/>;

 if(!ready)return <main className="welcome">{brand}<p className="muted">{tr("Открываем ваш кабинет…")}</p></main>;
 if(publicMode)return <main className="public-page"><header>{brand}<span className="badge"><ShieldCheck size={15}/> {tr(" Только просмотр")}</span></header>{errorBox}<div className="page-title"><div><p className="eyebrow">{tr("Статистика хора")}</p><h1>{publicData?.name||tr("Отчёт коллектива")}</h1><p>{tr("Посещения и пропуски по датам. Данные обновляются при открытии отчёта.")}</p></div></div>{statisticsView}<section className="statistics-filters" aria-label={tr("Период статистики")}>{period}</section></main>;
 if(!user)return <main className="welcome">{brand}{errorBox}<LanguageSetting/><div className="welcome-art" aria-hidden="true"><span>♪</span><span>♫</span><span>♪</span></div><p className="eyebrow">{tr("Меньше таблиц. Больше музыки.")}</p><h1>{tr("Ваш хор.")}<br/>{tr("В одном ритме.")}</h1><p>{tr("Расписание спевок, простые отметки и понятная статистика — в одном месте.")}</p><a className="button primary" href={((typeof window!=='undefined'&&(window as any).CHOIR_LOCAL)?'/auth/login?return_to=':'/signin-with-chatgpt?return_to=')+encodeURIComponent(typeof window!=='undefined'?location.pathname+location.search:'/')} target="_top">{typeof window!=='undefined'&&(window as any).CHOIR_LOCAL?tr("Войти / зарегистрироваться"):tr("Войти через ChatGPT")}</a><small>{tr("У каждого дирижёра — свой отдельный кабинет.")}</small></main>;
 return <div className="app-shell" data-subgroups={usesGroupTerms||undefined}><aside id="sidebar" className={'sidebar '+(menu?'open':'')}>{brand}
 <div className="choir-picker">
  {choirs.length>0&&<>
   <div id="choir-list-label" className="choir-list-label">{tr("Коллектив")}</div>
   <ul className="choir-list" aria-labelledby="choir-list-label">
    {choirs.map(choir=>{
     const current=choir.id===doc?.id;
     return <li key={choir.id}>
      <button type="button" value={choir.id} aria-current={current?'true':undefined} onClick={()=>safe(async()=>{
       if(!current)await load(choir.id);
       if(docRef.current?.id===choir.id)setMenu(false);
      })}>
       <span>{choir.name}</span>{current&&<Check size={16} aria-hidden="true"/>}
      </button>
     </li>;
    })}
   </ul>
  </>}
  <button className="text-button" disabled={!online} title={!online?tr("Для этого действия нужен интернет."):undefined} onClick={()=>setDialog({type:'create',collectiveType:''})}><Plus size={16}/> {tr(" Новый коллектив")}</button>
 </div>
 <nav>{[['events',tr("Посещаемость"),CalendarDays],['repertoire',tr("Исполняемый репертуар"),Music2],['singing',tr("Общее пение"),MicVocal],['members',tr("Состав"),Users],['stats',tr("Статистика"),ChartNoAxesCombined]].filter(([id]:Any)=>view(tabSections[id])).map(([id,label,Icon]:Any)=><button key={id} className={tab===id?'active':''} onClick={()=>{setTab(id);setMenu(false);}}><Icon size={20}/>{label}</button>)}{(!doc||doc.owner)&&<button className={tab==='imports'?'active':''} onClick={()=>{setTab('imports');setMenu(false)}}><Upload size={20}/> {tr(" Импортировать таблицы")}</button>}</nav><div className="sidebar-bottom"><button className={['settings','exports','assistants'].includes(tab)?'active':''} onClick={()=>{setTab('settings');setMenu(false)}}><Settings size={19}/> {tr(" Настройки")}</button><button className={tab==='help'?'active':''} onClick={()=>{setTab('help');setMenu(false)}}><BookOpen size={19}/> {tr(" Инструкции")}</button>{!isApp&&<button onClick={requestInstall}><Download size={19}/> {tr(" Установить")}</button>}<button onClick={logout}><LogOut size={19}/> {tr(" Выйти")}</button><p>{tr("Для тех, кто собирает голоса вместе.")}</p></div></aside>
 <button type="button" className="sidebar-dismiss" aria-label={tr("Закрыть")} aria-controls="sidebar" onClick={()=>setMenu(false)}/>
 <main className="workspace"><header className="topbar"><button className="mobile-menu icon-button" aria-label={tr("Открыть меню")} aria-expanded={menu} aria-controls="sidebar" onClick={()=>setMenu(!menu)}><Menu/></button><span>{state?.name||tr("Кабинет дирижёра")}</span>{typeof window!=='undefined'&&(window as any).CHOIR_LOCAL&&<ImportNotifications user={user} onOpen={async n=>{if(repertoireDirty||singingDirty||mutation.current||syncing.current)throw Error(tr("Дождитесь сохранения изменений перед открытием импорта."));await load(n.choirId);if(docRef.current?.id!==n.choirId)return;setSelectedImport(n.jobId);setTab('imports');setMenu(false);const url=new URL(location.href);url.searchParams.set('tab','imports');url.searchParams.set('choir',n.choirId);url.searchParams.set('import',n.jobId);history.replaceState(null,'',url);}}/>}{typeof window!=='undefined'&&(window as any).CHOIR_LOCAL&&<SupportChat key={user} user={user}/>}<div className="connection">{!online?<><WifiOff size={16}/> {tr(" Без интернета")}</>:busy?tr("Сохраняем…"):queue.length?tr("В очереди: {0}",[queue.length]):<><ShieldCheck size={16}/> {tr(" Сохранено")}</>}</div></header><div ref={contentMotion} className={'content'+(tab==='stats'?' content-statistics':tab==='repertoire'?' content-repertoire':tab==='singing'?' content-singing':'')}>{errorBox}
 {undelivered.filter(issue=>issue.choirId===doc?.id).slice(-1).map(issue=><p className="hint" role="alert" key={issue.command.id}>
  {issue.groupName&&<strong>{issue.groupName} · </strong>}{tr('Изменение осталось на устройстве. {0}',[tr(issue.reason)])}
  {issue.changes.map((change:Any)=><small className="block" key={change.field}>{describeUndelivered(change,issue.command,issue.choirId===doc?.id?state:undefined)}</small>)}
 </p>)}
 {tab==='help'&&<HelpPage key={(doc?.id||'empty')+savedType} collectiveType={savedType}/>}{tab==='settings'&&<><div className="page-title"><div><p className="eyebrow">{tr("Ваш коллектив — ваши правила")}</p><h1>{tr("Настройки")}</h1><p>{tr("Самое необходимое для работы дирижёра.")}</p></div></div><LanguageSetting account/></>}
 {!state&&!online&&tab!=='help'?<p className="hint">{tr('Для первого открытия коллектива или проверки прав помощника нужен интернет.')}</p>:!state&&tab!=='help'?<div className="onboarding"><p className="eyebrow">{tr("Добро пожаловать")}</p><h1>{tr("Ваш первый коллектив")}</h1><p>{tr("Выберите тип коллектива, затем добавьте участников и настройте расписание.")}</p><button className="primary" onClick={()=>setDialog({type:'create',collectiveType:''})}><Plus size={18}/> {tr(" Создать коллектив")}</button></div>:state?<>
 {!online&&['imports','assistants'].includes(tab)&&<p className="hint" role="status">{tr('Для этого действия нужен интернет.')}</p>}
 {tab==='imports'&&online&&(doc.owner?<TableImport key={doc.id} choirId={doc.id} choirName={state.name} user={user} selectedId={selectedImport} blocked={busy||queue.some(q=>q.choirId===doc.id)||repertoireDirty||singingDirty} onDataChanged={()=>{const id=docRef.current?.id;if(!id||mutation.current||syncing.current||repertoireDirty||singingDirty)return;api('choirs/'+id).then(d=>{if(docRef.current?.id===id&&!mutation.current&&!syncing.current)stash(d)}).catch(()=>{})}}/>:<p className="hint">{tr("Импортировать таблицы может только владелец хора.")}</p>)}
 {tab==='assistants'&&online&&doc.owner&&<AssistantAccess key={doc.id} choirId={doc.id} request={api} busy={busy} command={command} notify={notify} back={()=>setTab('settings')}/>}
 {tab==='exports'&&<><button className="text-button" onClick={()=>setTab('settings')}>{tr("Настройки")}</button><ArchiveExport key={doc.id} doc={{...doc,access}} today={dateNow} online={online} pending={queue.some(q=>q.choirId===doc.id)} blocked={busy||repertoireDirty||singingDirty}/></>}
 {tab==='events'&&view('attendance')&&<><div className="page-title"><div><p className="eyebrow">{tr("Встречаемся, чтобы звучать вместе")}</p><h1>{tr("Посещаемость")}</h1><p>{tr("Расписание и посещаемость вашего хора.")}</p></div></div><div className="calendar-toolbar"><div className="month-picker"><button className="icon-button" aria-label={tr("Предыдущий месяц")} onClick={()=>selectMonth(-1)}><ChevronLeft size={19}/></button><h2>{month&&fmt(month+'-01',{month:'long',year:'numeric'})}</h2><button className="icon-button" aria-label={tr("Следующий месяц")} onClick={()=>selectMonth(1)}><ChevronRight size={19}/></button></div><EventAddMenu disabled={busy||!edit('attendance')} onSelect={kind=>setDialog({type:'event',kind})}/><button className="text-button" onClick={()=>{setMonth(dateNow.slice(0,7));setSelected('')}}>{tr("Текущий месяц")}</button></div><RehearsalCalendar month={month} today={dateNow} events={events} selected={event?.id} onSelect={id=>{setSelected(id);setQuery('');}} disabled={busy} onAdd={edit('attendance')?date=>setDialog({type:'event',kind:'rehearsal',date}):undefined}/>{!events.length&&<div className="panel"><Empty title={tr("Здесь появятся ваши спевки")}>{tr("Выберите день недели в расписании или добавьте разовую встречу.")}</Empty>{doc.owner&&<button className="primary centered" onClick={()=>setDialog({type:'schedule'})}>{tr("Настроить расписание")}</button>}</div>}
 {event&&<section className="panel attendance" ref={attendanceRef} tabIndex={-1} aria-label={tr("Посещаемость выбранной встречи")}><div className="panel-heading"><div><p className="eyebrow">{KIND[event.kind]}</p><h2>{usesGroupTerms?eventLabel(event):event.title==='Спевка'?fmt(event.date):event.title}</h2><p className="muted">{fmt(event.date,{weekday:'long',day:'numeric',month:'long'})} · {event.time}</p></div><div className="event-actions" hidden={!edit('attendance')}>{event.status==='held'?<span className="badge">{tr("Проведена")}</span>:event.status!=='cancelled'&&event.date<=dateNow&&<button disabled={busy} onClick={()=>setDialog({type:'close',event,missing:expectedMembers.length-known})}>{tr("Завершить спевку")}</button>}<button className="danger" disabled={busy||!online&&!doc.owner||repertoireDirty||!!event.repertoireId&&!edit('repertoire')} onClick={()=>setDialog({type:'deleteEvent',event,before:eventDeletionSnapshot(state,event)})}><Trash2 size={17}/> {tr(" Удалить")}</button><details className="more"><summary aria-label={tr("Действия со спевкой")}><MoreHorizontal/></summary><div>{event.status==='cancelled'?<button disabled={busy} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');command('eventStatus',{eventId:event.id,status:'planned'});}}>{tr("Восстановить спевку")}</button>:<button onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setDialog({type:'cancel',event});}}>{tr("Отменить с причиной")}</button>}</div></details></div></div>
 {event.status==='cancelled'?<div className="cancel-notice"><strong>{tr("Спевка отменена")}</strong><p>{event.reason}</p><small>{tr("Не учитывается в посещаемости.")}</small></div>:<><div className="attendance-summary"><span><b>{present}</b> {tr(" пришли")}</span><span><b>{expectedMembers.filter((m:Any)=>eventMarks[m.id]?.[0]==='absent').length}</b> {tr(" отсутствовали")}</span><span><b>{expectedMembers.length-known}</b> {tr(" не отмечены")}</span><span>{tr("Всего в составе: ")}<b>{expectedMembers.length}</b></span></div><div className="filter-row"><div className="voice-buttons" role="group" aria-label={tr("Партии хора")}>{voiceOptions.map(v=><button key={v} type="button" aria-pressed={voice===v} onClick={()=>setVoice(voice===v?'':v)}>{voiceLabel(v)}</button>)}</div>{canMark&&<button className="text-button" disabled={busy||!expectedMembers.some((m:Any)=>!eventMarks[m.id])} onClick={()=>setDialog({type:'bulk',event,changes:expectedMembers.filter((m:Any)=>!eventMarks[m.id]).map((m:Any)=>({memberId:m.id,before:null,value:['present',false,null]}))})}>{tr("Отметить остальных")}</button>}</div>{!canMark&&<div className="hint">{edit('attendance')?tr("Отметки откроются в день спевки."):tr("Только просмотр посещаемости")}</div>}{members.length?<div className="singer-list compact-grid">{members.map((m:Any)=>{const record=eventMarks[m.id],p=phase(m,event.date);return <div className="singer" key={m.id}><div className="singer-name"><strong>{m.name}</strong>{(m.voice||p?.level==='trial')&&<small>{[voiceLabel(m.voice),p?.level==='trial'?tr("Испытательный срок"):''].filter(Boolean).join(' · ')}</small>}{record?.[1]&&<small className="late-label">{tr("Опоздал")}{record[2]!==null?tr(" на ")+record[2]+tr(" мин."):''}</small>}{record?.[0]==='excused'&&<small className="excused-label">{tr("Освобождён")}</small>}</div><div className="mark-buttons"><button aria-label={tr("Присутствует: ")+m.name} title={tr("Присутствует")} aria-pressed={record?.[0]==='present'} disabled={busy||!canMark} className={record?.[0]==='present'?'is-present':''} onClick={()=>mark(m,record?.[0]==='present'?null:['present',false,null])}><Check size={20}/><span>{tr("Был")}</span></button><button aria-label={tr("Отсутствует: ")+m.name} title={tr("Отсутствует")} aria-pressed={record?.[0]==='absent'} disabled={busy||!canMark} className={record?.[0]==='absent'?'is-absent':''} onClick={()=>mark(m,record?.[0]==='absent'?null:['absent',false,null])}><X size={20}/><span>{tr("Не был")}</span></button>{state.lateEnabled&&<details className="mark-more"><summary aria-label={tr("Другие отметки: ")+m.name} title={tr("Другие отметки")} className={record?.[1]?'is-late':''}>{record?.[1]?<Clock size={20}/>:<MoreHorizontal size={20}/>}</summary><div className="mark-popover">{state.lateEnabled&&<button aria-label={tr("Опоздание: ")+m.name} disabled={busy||!canMark} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');setDialog({type:'late',event,member:m,before:record||null});}}><Clock size={18}/> {tr(" Опоздание")}</button>}</div></details>}</div></div>})}</div>:<Empty title={selectedVoice?tr("В этой партии нет участников"):tr("Состав пока пуст")}>{selectedVoice?tr("Выберите другую партию."):tr("Добавьте хористов во вкладке «Состав». Здесь показываются участники, активные сейчас и на дату спевки.")}</Empty>}<div className="panel-footer">{tr("На паузе и выбывшие скрыты. Для возвращения откройте ")}<button className="text-button" onClick={()=>{setTab('members');setShowArchived(true);setQuery('')}}>{tr("Состав")}</button> {tr(" и выберите «Активный» с датой возвращения. История доступна в статистике.")}<br/>{tr("Повторное нажатие снимает отметку.")}{state.lateEnabled&&tr(" Опоздание — в меню «⋯».")}</div></>}
 </section>}</>}
 {view('repertoire')&&(tab==='repertoire'||repertoireDirty)&&<div hidden={tab!=='repertoire'}><RepertoireCalendar editorScope={doc.owner?{user,choirId:doc.id}:undefined} readOnly={!edit('repertoire')} manageEvents={edit('attendance')} key={doc.id+String(edit('repertoire'))} today={dateNow} state={state} personalTitles={doc.songTitles} busy={busy} error={error} command={command} onDirtyChange={setRepertoireDirty}/></div>}
 {tab==='members'&&view('members')&&<><div className="page-title"><div><p className="eyebrow">{tr("Каждый голос важен")}</p><h1>{tr("Состав хора")}</h1><p>{tr("Участники, партии и история участия.")}</p></div><button className="primary" disabled={!edit('members')} onClick={()=>setDialog({type:'member'})}><Plus size={18}/> {tr(" Добавить хориста")}</button></div><div className="roster-summary" aria-label={tr("Статистика состава")}>{voiceOptions.map(v=><span key={v}>{voiceLabel(v)}: <b>{voiceCounts.get(voiceKey(v))||0}</b></span>)}<span>{tr("Всего в составе: ")}<b>{activeMembers.length}</b></span><span>{tr("На паузе: ")}<b>{pausedCount}</b></span><span>{tr("На испытательном сроке: ")}<b>{trialCount}</b></span></div><div className="filter-row roster-filters"><label className="search"><Search size={18}/><input placeholder={tr("Поиск по имени")} aria-label={tr("Поиск участника")} value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="voice-buttons" role="group" aria-label={tr("Фильтр состава по партии")}>{voiceOptions.map(v=><button key={v} type="button" aria-pressed={rosterVoice===v} onClick={()=>setRosterVoice(rosterVoice===v?'':v)}>{voiceLabel(v)}</button>)}</div><label className="check-label"><input type="checkbox" checked={showArchived} onChange={e=>setShowArchived(e.target.checked)}/> {tr(" Показать выбывших")}</label></div><p className="roster-filter-note">{tr("Показано: ")}{rosterMembers.length}{selectedRosterVoice?' · '+voiceLabel(selectedRosterVoice):tr(" · Все партии")}{voiceOptions.length>0&&tr(". Повторное нажатие снимает фильтр партии.")}</p><div className="panel members-grid compact-grid">{rosterMembers.map((m:Any)=>{const p=phase(m,dateNow)||m.history[0];return <div className="member-row" key={m.id}><div className="singer-name"><strong>{m.name}</strong>{m.voice&&<small>{voiceLabel(m.voice)}</small>}</div><div className="member-actions"><button className={'badge status-'+p.status+(p.status==='active'&&p.level==='trial'?' status-trial':'')} title={p.level==='trial'?tr("Испытательный срок"):undefined} disabled={!edit('members')} aria-label={tr("Статус: ")+m.name} onClick={()=>setDialog({type:'phase',member:m})}>{STATUS[p.status]}</button><button className="icon-button" aria-label={(edit('members')?tr("Редактировать "):tr("Посмотреть "))+m.name} onClick={()=>setDialog({type:edit('members')?'memberEdit':'memberView',member:m})}><MoreHorizontal size={20}/></button></div></div>})}{!rosterMembers.length&&<Empty title={state.members.length?tr("Никого не найдено"):tr("Знакомство с коллективом")}>{state.members.length?tr("Измените поиск или снимите фильтр партии."):tr("Добавьте первого участника. Партию можно указать сейчас или позже.")}</Empty>}</div>{view('repertoire')&&<Conductors state={state} busy={busy||!edit('repertoire')} command={command}/>}</>}
 {view('singing')&&(tab==='singing'||singingDirty)&&<div hidden={tab!=='singing'}><CommonSinging editorScope={doc.owner?{user,choirId:doc.id}:undefined} readOnly={!edit('singing')} key={doc.id+String(edit('singing'))} state={state} personalTitles={doc.singingTitles} today={dateNow} busy={busy} error={error} command={command} onDirtyChange={setSingingDirty}/></div>}
 {tab==='stats'&&view('statistics')&&<><div className="page-title"><div><p className="eyebrow">{tr("Общая картина")}</p><h1>{tr("Статистика")}</h1></div>{doc.owner&&<button className="primary" onClick={()=>setDialog({type:'share'})}><LinkIcon size={18}/> {tr(" Поделиться")}</button>}</div>{from>to?<div className="alert">{tr("Начало периода должно быть раньше конца.")}</div>:statisticsView}<section className="statistics-filters" aria-label={tr("Период статистики")}>{period}</section></>}
 {tab==='settings'&&<>{typeof window!=='undefined'&&(window as any).CHOIR_LOCAL&&<section className="panel settings-card telegram-settings"><h2><svg className="telegram-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#229ED9"/><path fill="white" d="m5.2 11.5 12.9-5c.6-.2 1 .1.8.9l-2.2 10.3c-.2.7-.6.9-1.2.5l-3.4-2.5-1.7 1.6c-.2.2-.3.3-.6.3l.3-3.5 6.3-5.7c.3-.3-.1-.4-.5-.2l-7.8 4.9-3.4-1.1c-.7-.2-.7-.5.5-.9Z"/></svg>Telegram</h2><p className="muted">{tr("Привяжите Telegram к своему аккаунту для входа по коду и восстановления пароля.")}</p><a className="button" href="/auth/telegram">{tr("Настроить Telegram")}</a></section>}<section className="panel settings-card archive-settings"><h2>{tr("Выгрузка и печать")}</h2><button onClick={()=>setTab('exports')}><Download size={17}/> {tr(" Выгрузка и печать")}</button></section>{!doc.owner?<div className="hint">{tr("Настройки хора доступны владельцу. Доступные разделы и действия определяются вашими правами.")}</div>:<div className="settings-grid"><section className="panel settings-card"><h2>{tr("Коллектив")}</h2><form key={doc.id} onSubmit={e=>safe(()=>saveSettings(e))}><Field label={tr("Название")}><input name="name" defaultValue={state.name} maxLength={120} required key={state.name}/></Field><CollectiveTypeField key={savedType} defaultValue={savedType} disabled={busy}/><TimezoneField key={doc.id+state.timezone} value={state.timezone} disabled={busy}/><label className="toggle-row"><span><strong>{tr("Учитывать опоздания")}</strong><small>{tr("Показывать кнопку часов рядом с отметками")}</small></span><input type="checkbox" name="lateEnabled" defaultChecked={state.lateEnabled}/></label><button className="primary" disabled={busy}>{tr("Сохранить")}</button></form>
  <DeleteCollective key={doc.id+':'+doc.revision} name={state.name} disabled={busy||!online||queue.some(q=>q.choirId===doc.id)||repertoireDirty||singingDirty}
   onDelete={()=>deleteCollective(doc.id,doc.revision,state.name)}/>
 </section><section className="panel settings-card"><CalendarDays className="section-icon"/><h2>{tr("Регулярные спевки")}</h2>{state.schedules.length?<><p className="schedule-main">{scheduleDays(state.schedules.at(-1)).map((d:number)=>DAYS[d]).join(', ')} · {state.schedules.at(-1).time}</p><p className="muted">{tr("С ")}{fmt(state.schedules.at(-1).from,{day:'numeric',month:'long',year:'numeric'})}</p></>:<p className="muted">{tr("Выберите один или два дня недели — все спевки появятся в календаре автоматически.")}</p>}<button onClick={()=>setDialog({type:'schedule'})}>{state.schedules.length?tr("Изменить расписание"):tr("Выбрать дни недели")}</button><p className="footnote">{tr("Разовые встречи добавляйте во вкладке «Посещаемость». Отмены сохраняются с причиной.")}</p></section><section className="panel settings-card"><LinkIcon className="section-icon"/><h2>{tr("Статистика для хористов")}</h2>{shareView}</section><section className="panel settings-card"><Users className="section-icon"/><h2>{tr("Помощники дирижёра")}</h2><button onClick={()=>setTab('assistants')}>{tr("Помощники")}<ChevronRight size={16}/></button></section><section className="panel settings-card"><Download className="section-icon"/><h2>{tr("История и перенос")}</h2><button onClick={()=>setTab('imports')}><Upload size={17}/> {tr(" Импортировать таблицы")}</button><p className="muted">{tr("Сохраните архив состава и посещений. Для Google Таблиц и Excel откройте раздел «Импортировать таблицы». Здесь можно восстановить JSON-архив в пустой коллектив.")}</p><div className="button-row"><button disabled={state.members.length>0||state.events.length>0||state.schedules.length>0||!!state.repertoire?.meetings.length||!!state.singing?.days.length||!!state.singing?.regents.length||!!state.singing?.pianists.length} onClick={()=>inputRef.current?.click()}><Upload size={17}/> {tr(" Импорт")}</button></div><input hidden type="file" ref={inputRef} accept=".json,application/json" onChange={e=>{const f=e.target.files?.[0];if(f)openImport(f);e.target.value='';}}/><p className="footnote">{tr("Импорт доступен в пустой коллектив. Перед загрузкой увидите состав и количество событий.")}</p></section><section className="panel settings-card"><Music2 className="section-icon"/><h2>{tr("Всегда под рукой")}</h2><p className="muted">{tr("Установите приложение на телефон. На iPhone: «Поделиться» → «На экран Домой».")}</p>{!isApp&&<button onClick={requestInstall}>{tr("Установить приложение")}</button>}<p className="footnote">{tr("Изменения сохраняются на устройстве и автоматически отправляются при подключении.")}</p></section></div>}</>}
 </>:null}
 </div><footer className="app-footer"><Music2 size={15}/> {tr(" Созвучие ")}<span>{tr("Порядок в отметках. Свобода в музыке.")}</span></footer></main>
 {toast&&<div className="toast" role="status"><Check size={18}/>{toast}</div>}
 {conflict&&<OfflineConflict key={conflict.command.id} choirId={conflict.choirId} groupName={choirs.find(c=>c.id===conflict.choirId)?.name||''} operation={tr(queueLabel[conflict.command.type]||'Изменение')} conflict={conflict.conflict} command={conflict.command} state={doc?.id===conflict.choirId?doc.state:undefined} busy={resolving} onResolve={chooseVersion}/>}
 {dialog&&!conflict&&<div className="modal-backdrop" onClick={e=>{if(e.target===e.currentTarget&&!busy)setDialog(null)}}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button className="modal-close icon-button" disabled={busy} onClick={()=>setDialog(null)} aria-label={tr("Закрыть")}><X/></button><h2 id="modal-title">{{create:tr("Новый коллектив"),schedule:tr("Расписание спевок"),member:tr("Добавить хориста"),phase:tr("Участие в коллективе"),memberEdit:tr("Карточка участника"),memberView:tr("Карточка участника"),event:dialog.kind==='service'?tr("Собрание"):dialog.kind==='concert'?tr("Выступление"):tr("Добавить спевку"),cancel:tr("Отменить спевку"),deleteEvent:tr("Удалить мероприятие?"),late:tr("Опоздание"),close:tr("Завершить спевку"),bulk:tr("Отметить остальных"),import:tr("Проверка импорта"),join:tr("Приглашение в коллектив"),share:tr("Поделиться статистикой")}[dialog.type as string]}</h2>{errorBox}<form onSubmit={submit}>
 {(dialog.type==='memberEdit'||dialog.type==='phase')&&edit('members')&&
  <button type="button" className="member-delete" disabled={busy||!online&&!doc.owner} onClick={deleteRosterMember}>
   <Trash2 size={18} aria-hidden="true"/>{tr("Удалить участника")}
  </button>}
 {dialog.type==='share'&&shareView}
 {dialog.type==='create'&&<>
  <CollectiveTypeField autoFocus value={dialog.collectiveType} onChange={e=>setDialog({...dialog,collectiveType:e.target.value})} disabled={busy}/>
  <Field label={dialog.collectiveType==='choir'?tr("Название хора",[],undefined,'choir'):dialog.collectiveType==='orchestra'?tr("Название коллектива",[],undefined,'choir'):tr("Название",[],undefined,'choir')}>
   <input name="name" required maxLength={120} placeholder={dialog.collectiveType==='choir'?tr("Например, Молодёжный хор",[],undefined,'choir'):dialog.collectiveType==='orchestra'?tr("Например, Молодёжный оркестр",[],undefined,'choir'):undefined}/>
  </Field>
  <TimezoneField disabled={busy} collectiveType={dialog.collectiveType}/>
 </>}
 {dialog.type==='schedule'&&<><p>{tr("Даты появятся автоматически. История и уже внесённые отметки сохранятся.")}</p><Field label={tr("Первый день спевки")}><select aria-label={tr("Первый день спевки")} name="weekday" defaultValue={scheduleDays(state?.schedules.at(-1))[0]??2}>{[1,2,3,4,5,6,0].map(i=><option key={i} value={i}>{DAYS[i]}</option>)}</select></Field><Field label={tr("Второй день спевки")}><select aria-label={tr("Второй день спевки")} name="secondWeekday" defaultValue={scheduleDays(state?.schedules.at(-1))[1]??''}><option value="">{tr("Один раз в неделю")}</option>{[1,2,3,4,5,6,0].map(i=><option key={i} value={i}>{DAYS[i]}</option>)}</select></Field><Field label={tr("Время")}><input type="time" name="time" required defaultValue={state?.schedules.at(-1)?.time||'19:00'}/></Field><Field label={tr("Начиная с даты")}><input type="date" name="from" required min={dateNow} defaultValue={dateNow}/></Field></>}
 {(dialog.type==='member'||dialog.type==='memberEdit')&&<><Field label={tr("Имя и фамилия")}><input autoFocus={dialog.type==='member'} name="name" autoCapitalize="words" required maxLength={120} defaultValue={dialog.member?.name}/></Field><Field label={tr("Партия")}><input name="voice" list="voices" maxLength={40} placeholder={tr("Например, сопрано")} defaultValue={voiceLabel(dialog.member?.voice||'')}/><datalist id="voices">{voiceOptions.map(x=><option key={x} value={voiceLabel(x)}>{voiceLabel(x)}</option>)}</datalist></Field></>}
 {(dialog.type==='member'||dialog.type==='memberEdit')&&edit('members')&&<MemberContacts key={doc.id+':'+(dialog.member?.id||'new')} member={dialog.member}/>}
 {(dialog.type==='member'||dialog.type==='phase')&&<><Field label={dialog.type==='member'?tr("Дата вступления"):tr("Статус действует с")}><input type="date" name="from" defaultValue={dateNow} required/></Field>{dialog.type==='phase'&&<><p>{dialog.member.name}</p><Field label={tr("Статус")}><select name="status" defaultValue={phase(dialog.member,dateNow)?.status||'active'}>{Object.entries(STATUS).map(([v,l]:Any)=><option key={v} value={v}>{l}</option>)}</select></Field></>}<Field label={tr("Состав")}><select name="level" defaultValue={dialog.member?phase(dialog.member,dateNow)?.level:'main'}><option value="main">{tr("Основной состав")}</option><option value="trial">{tr("Испытательный срок")}</option></select></Field>{dialog.type==='phase'&&<><Field label={tr("Причина / примечание (только для дирижёра)")}><textarea name="reason" maxLength={300} placeholder={tr("Например, декрет")}/></Field><details><summary>{tr("История изменений")}</summary>{[...dialog.member.history].sort((a:Any,b:Any)=>a.from.localeCompare(b.from)).map((h:Any,i:number,history:Any[])=><p key={i}>{fmt(h.from,{day:'numeric',month:'long',year:'numeric'})} — {transitionLabel({...h,previousStatus:history[i-1]?.status})}{h.reason?' · '+h.reason:''}</p>)}</details><p className="footnote">{tr("Для возвращения после паузы или выхода выберите «Активный» с датой возвращения. Все переходы и прежние отметки сохраняются. Если несколько изменений относятся к одному дню, для отметок действует последнее.")}</p></>}</>}
 {dialog.type==='memberView'&&<><p><b>{dialog.member.name}</b> · {voiceLabel(dialog.member.voice)}</p>{view('members')&&<MemberContacts key={doc.id+':'+dialog.member.id} member={dialog.member} readOnly/>}<p className="hint">{tr("Только просмотр состава")}</p>{[...dialog.member.history].sort((a:Any,b:Any)=>a.from.localeCompare(b.from)).map((h:Any,i:number,all:Any[])=><p key={i}>{fmt(h.from,{day:'numeric',month:'long',year:'numeric'})} — {transitionLabel({...h,previousStatus:all[i-1]?.status})}{h.reason?' · '+h.reason:''}</p>)}</>}
 {dialog.type==='event'&&<><Field label={tr("Название")}>
  {usesGroupTerms?<input name="title" value={dialog.eventTitle??tr(defaultEventTitle(dialog.kind))} onChange={e=>setDialog({...dialog,eventTitle:e.target.value})} required maxLength={120}/>
   :<input name="title" defaultValue={dialog.kind==='service'?tr("Собрание"):tr("Спевка")} required maxLength={120}/>}
 </Field><div className="form-pair"><Field label={tr("Дата")}><input name="date" type="date" required defaultValue={dialog.date||dateNow}/></Field><Field label={tr("Время")}><input name="time" type="time" required defaultValue="19:00"/></Field></div><details><summary>{tr("Тип встречи")}</summary><Field label={tr("Событие")}><select name="kind" {...(usesGroupTerms?{value:dialog.kind,onChange:(e:React.ChangeEvent<HTMLSelectElement>)=>setDialog({...dialog,kind:e.target.value})}:{defaultValue:dialog.kind||'rehearsal'})}><option value="rehearsal">{tr("Спевка")}</option><option value="service">{tr("Служение")}</option><option value="concert">{tr("Выступление")}</option></select></Field></details></>}
 {dialog.type==='deleteEvent'&&<><p><b>{eventLabel(dialog.event)}</b><br/>{fmt(dialog.event.date,{day:'numeric',month:'long',year:'numeric'})} · {dialog.event.time}</p><p>{tr("Мероприятие исчезнет из календаря и больше не будет учитываться в статистике посещаемости.")}</p>{dialog.event.repertoireId&&<p className="hint">{tr("Связанный репертуар этой встречи тоже будет удалён и исключён из статистики исполнений.")}</p>}{dialog.event.source==='regular'&&<p>{tr("Удалится только эта дата. Остальное расписание сохранится.")}</p>}<p className="footnote">{tr("Восстановить мероприятие через приложение нельзя.")}</p></>}
 {dialog.type==='cancel'&&<><p>{fmt(dialog.event.date)} · {dialog.event.time}</p><Field label={tr("Причина отмены")}><textarea autoFocus name="reason" maxLength={300} required placeholder={tr("Например, праздничное служение вместо спевки")}/></Field><p className="footnote">{tr("Спевка останется в календаре. Отмена не снизит посещаемость; отметки сохранятся на случай восстановления.")}</p></>}
 {dialog.type==='late'&&<><p>{dialog.member.name}</p><Field label={tr("На сколько минут (необязательно)")}><input autoFocus type="number" name="minutes" min={0} max={1440} defaultValue={dialog.before?.[2]??''} placeholder={tr("Например, 10")}/></Field><p className="footnote">{tr("Хорист будет отмечен как присутствовавший с опозданием.")}</p></>}
 {dialog.type==='close'&&<><p>{fmt(dialog.event.date)}</p>{dialog.missing>0?<p className="hint">{tr("Не отмечены ")}{dialog.missing} {tr(" участников. Они останутся неотмеченными, а статистика будет предварительной.")}</p>:<p>{tr("Все участники отмечены. Спевка появится в статистике.")}</p>}</>}
 {dialog.type==='bulk'&&<><p>{tr("Отметить присутствовавшими ")}{dialog.changes.length} {tr(" участников без отметок?")}</p><p className="footnote">{tr("Ранее внесённые отметки сохранятся. Для исправления нажмите на отметку участника.")}</p></>}
 {dialog.type==='import'&&<><p>{tr("Участников: ")}<b>{dialog.data.members.length}</b> {tr(" · Событий: ")}<b>{dialog.data.events.length}</b></p><p>{tr("Первые участники: ")}{dialog.data.members.slice(0,5).map((m:Any)=>m.name).join(', ')}</p>{dialog.data.warnings?.length>0&&<div className="hint">{dialog.data.warnings.slice(0,6).map((w:string,i:number)=><p key={i}>{w}</p>)}</div>}<p className="footnote">{tr("Пустые ячейки не превращаются в пропуски. Статусы пауз после переноса нужно проверить отдельно.")}</p></>}
 {dialog.type==='join'&&<p>{tr("Принять приглашение? Разделы и права доступа назначены владельцем хора.")}</p>}

 {!['share','memberView'].includes(dialog.type)&&<div className="modal-actions">
 <button type="button" disabled={busy} onClick={()=>setDialog(null)}>{tr("Назад")}</button><button className={['cancel','deleteEvent'].includes(dialog.type)?'danger':'primary'} disabled={busy}>{busy?(dialog.type==='deleteEvent'?tr("Удаляем…"):tr("Сохраняем…")):dialog.type==='deleteEvent'?tr("Удалить мероприятие"):dialog.type==='cancel'?tr("Отменить спевку"):dialog.type==='import'?tr("Перенести данные"):dialog.type==='join'?tr("Принять приглашение"):dialog.type==='event'?tr("Добавить"):tr("Сохранить")}</button></div>}
 </form></section></div>}
 </div>;
}
