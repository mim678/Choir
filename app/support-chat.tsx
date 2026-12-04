'use client';
import {tr,translated,uiLocale} from '@/lib/i18n.mjs';

import {useCallback,useEffect,useRef,useState} from 'react';
import {MessageCircle,Paperclip,Send,Mic,Square,X,Download,Bell,LoaderCircle,Volume2} from 'lucide-react';
import {accountFetch,currentAccount} from '@/lib/browser-session.mjs';
import {restoreDraft,persistDraft,acknowledgeDraft,supportDraftPrefix} from '@/lib/support-draft.mjs';
import './support-chat.css';
type Attachment={id:string;name:string;mime:string;kind:string;size:number};
type Message={id:number;role:'user'|'admin';text:string;createdAt:number;delivery:string;files:Attachment[]};
type TextDraft={id:string;text:string;at:number};
type Draft={id:string;file:File;kind:string;uploaded?:Attachment};
const MAX_FILE=20*1024*1024;
const uuid=()=>crypto.randomUUID();
const size=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+tr(" МБ"):Math.ceil(n/1024)+tr(" КБ");
const date=(n:number)=>new Date(n).toLocaleString(uiLocale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
export const openSupport=()=>window.dispatchEvent(new Event('choir-support-open'));
async function api(path:string,data?:unknown){
 const r=await accountFetch('/api/support/'+path,{method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store'});
 const result:any=await r.json();if(!r.ok)throw Error(result.error||tr("Не удалось связаться с поддержкой."));return result;
}
function DraftVoice({file}:{file:File}){const [src,setSrc]=useState('');useEffect(()=>{const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url)},[file]);return src?<audio controls preload="metadata" src={src}/>:null;}
function MessageText({text}:{text:string}){return <p>{text.split(/(https?:\/\/[^\s<>"]+)/gi).map((part,i)=>/^https?:\/\//i.test(part)?<a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a>:part)}</p>;}
function FileView({file,user}:{file:Attachment;user:string}){
 const url='/api/support/files/'+file.id+'?account='+encodeURIComponent(user),preview=url+'&preview=1';
 return <div className="support-attachment">
  {file.kind==='image'&&<a href={url} download={file.name}><img src={preview} alt={file.name} loading="lazy"/></a>}
  {(file.kind==='voice'||file.kind==='audio')&&<audio controls preload="metadata" src={preview} aria-label={file.name}/>}
  {file.kind==='video'&&<video controls playsInline preload="metadata" src={preview} aria-label={file.name}/>}
  <a href={url} download={file.name}><Download size={16}/><span>{file.name}<small>{size(file.size)}</small></span></a>
 </div>;
}
export function SupportChat({user}:{user:string}){
 const [open,setOpen]=useState(false),[status,setStatus]=useState<{unread:number;latest:number;publicKey:string;enabled:boolean}|null>(null),[messages,setMessages]=useState<Message[]>([]),[hasMore,setHasMore]=useState(false),[loaded,setLoaded]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(false),[drafts,setDrafts]=useState<Draft[]>([]),[sending,setSending]=useState(false),[progress,setProgress]=useState(''),[recording,setRecording]=useState(false),[recordSeconds,setRecordSeconds]=useState(0),[micPending,setMicPending]=useState(false),[pushState,setPushState]=useState(''),[pushBusy,setPushBusy]=useState(false),[online,setOnline]=useState(true);
 const dialog=useRef<HTMLDialogElement>(null),log=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null),textarea=useRef<HTMLTextAreaElement>(null),recorder=useRef<MediaRecorder|null>(null),stream=useRef<MediaStream|null>(null),alive=useRef(true),draftRef=useRef<Draft[]>([]),nearBottom=useRef(true),pending=useRef<{id:string;key:string}|null>(null),lastStatus=useRef(0),sendingRef=useRef(false),openingElement=useRef<HTMLElement|null>(null),recordTimer=useRef<ReturnType<typeof setInterval>|null>(null),readThrough=useRef(0);
 const [textDraft,setTextDraft]=useState<TextDraft|null>(()=>{try{return restoreDraft(user)}catch{return null}});
 const latestDraft=useRef(textDraft),text=textDraft?.text||'';
 const storageError=()=>setError(tr("Текст остался в форме. Сохранить черновик на устройстве не удалось."));
 function editText(value:string){
  if(currentAccount()!==user)return;
  const next=value?{id:uuid(),text:value,at:Date.now()}:null;
  try{persistDraft(user,latestDraft.current,next)}catch{storageError()}
  latestDraft.current=next;
  setTextDraft(next);
 }
 useEffect(()=>{
  function changed(e:StorageEvent){
   const draft=latestDraft.current;
   if(currentAccount()!==user||!draft||e.storageArea!==localStorage||e.newValue!==null)return;
   if(e.key!==null&&e.key!==supportDraftPrefix(user)+draft.id)return;
   try{const next=restoreDraft(user);latestDraft.current=next;setTextDraft(next)}catch{storageError()}
  }
  window.addEventListener('storage',changed);
  return ()=>window.removeEventListener('storage',changed);
 },[user]);
 useEffect(()=>{draftRef.current=drafts},[drafts]);
 const refreshStatus=useCallback(async()=>{if(!navigator.onLine)return;try{const data=await api('status');if(!alive.current)return;setStatus(data);if(data.unread&&data.latest>lastStatus.current)setNotice(true);lastStatus.current=data.latest;}catch{}},[]);
 useEffect(()=>{
  alive.current=true;setOnline(navigator.onLine);
  const show=()=>setOpen(true),connection=()=>{setOnline(navigator.onLine);if(navigator.onLine)void refreshStatus()};
  const workerMessage=(e:MessageEvent)=>{if(e.data?.type==='CHOIR_SUPPORT_OPEN')show()};
  window.addEventListener('choir-support-open',show);window.addEventListener('online',connection);window.addEventListener('offline',connection);window.addEventListener('focus',refreshStatus);navigator.serviceWorker?.addEventListener('message',workerMessage);
  if(new URL(location.href).searchParams.get('support')==='1')show();
  void refreshStatus();const timer=setInterval(refreshStatus,5000);
  return()=>{alive.current=false;clearInterval(timer);window.removeEventListener('choir-support-open',show);window.removeEventListener('online',connection);window.removeEventListener('offline',connection);window.removeEventListener('focus',refreshStatus);navigator.serviceWorker?.removeEventListener('message',workerMessage);if(recordTimer.current)clearInterval(recordTimer.current);if(recorder.current?.state==='recording')recorder.current.stop();stream.current?.getTracks().forEach(t=>t.stop());};
 },[refreshStatus,user]);
 useEffect(()=>{
  if(open){openingElement.current=document.activeElement as HTMLElement;dialog.current?.showModal();setNotice(false);}
  else{dialog.current?.close();openingElement.current?.focus();}
 },[open]);
 const merge=(rows:Message[])=>setMessages(previous=>{const byId=new Map(previous.map(m=>[m.id,m]));for(const m of rows)byId.set(m.id,m);return Array.from(byId.values()).sort((a,b)=>a.id-b.id)});
 useEffect(()=>{
  if(!open)return;let active=true,inflight=false;
  const refresh=async()=>{if(inflight||!navigator.onLine)return;inflight=true;try{const data=await api('messages');if(!active)return;merge(data.messages);if(!loaded)setHasMore(data.hasMore);setLoaded(true);if(document.visibilityState==='visible'&&document.hasFocus()){const through=data.messages.at(-1)?.id||0;if(through>readThrough.current){await api('read',{through});readThrough.current=through;void refreshStatus();}setNotice(false);}}catch(e:any){if(active)setError(e.message)}finally{inflight=false;}};
  void refresh();const timer=setInterval(refresh,2500);window.addEventListener('focus',refresh);window.addEventListener('online',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{active=false;clearInterval(timer);window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);document.removeEventListener('visibilitychange',refresh)};
 },[open,loaded,refreshStatus]);
 useEffect(()=>{if(open&&nearBottom.current)log.current?.scrollTo({top:log.current.scrollHeight,behavior:'instant' as ScrollBehavior})},[messages,open]);
 useEffect(()=>{
  if(!('Notification'in window)||!('PushManager'in window)||!('serviceWorker'in navigator)){setPushState('unsupported');return;}
  setPushState(Notification.permission==='denied'?'denied':'off');
  if(Notification.permission==='granted')void navigator.serviceWorker.ready.then(async reg=>{const sub=await reg.pushManager.getSubscription();if(sub){await api('push/subscribe',sub.toJSON());if(alive.current)setPushState('on')}}).catch(()=>{});
 },[user]);
 async function enablePush(){
  if(pushBusy)return;setPushBusy(true);setError('');
  try{
   const permission=await Notification.requestPermission();if(permission!=='granted'){setPushState(permission==='denied'?'denied':'off');return;}
   const config=status||await api('status'),reg=await navigator.serviceWorker.ready;
   const key=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const subscription=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
   await api('push/subscribe',subscription.toJSON());setPushState('on');
  }catch{setError(tr("Не удалось включить уведомления. Проверьте разрешения приложения и попробуйте снова."))}finally{setPushBusy(false)}
 }
 async function older(){if(loading)return;setLoading(true);try{const data=await api('messages?before='+messages[0].id),height=log.current?.scrollHeight||0;nearBottom.current=false;merge(data.messages);setHasMore(data.hasMore);requestAnimationFrame(()=>{if(log.current)log.current.scrollTop+=log.current.scrollHeight-height});}catch(e:any){setError(e.message)}finally{setLoading(false)}}
 function addFiles(files:File[],kind='file'){
  if(draftRef.current.length+files.length>5){setError(tr("К сообщению можно прикрепить до 5 файлов."));return;}
  if(files.some(f=>!f.size||f.size>MAX_FILE)){setError(tr("Каждый файл должен быть непустым и не больше 20 МБ."));return;}
  setError('');setDrafts(old=>[...old,...files.map(file=>({id:uuid(),file,kind}))]);
 }
 async function send(){
  if(sendingRef.current||recording||!online||(!text.trim()&&!drafts.length))return;
  const sentDraft=latestDraft.current;
  sendingRef.current=true;setSending(true);setError('');
  try{
   const files=[];
   for(let n=0;n<drafts.length;n++){
    const draft=drafts[n];let attached=draft.uploaded;
    if(!attached){setProgress(tr("Загрузка файла {0} из {1}…",[n+1,drafts.length]));const params=new URLSearchParams({id:draft.id,name:draft.file.name,kind:draft.kind});const r=await accountFetch('/api/support/uploads?'+params,{method:'POST',body:draft.file,headers:{'Content-Type':'application/octet-stream'}});const data:any=await r.json().catch(()=>({error:r.status===413?tr("Файл превышает разрешённый размер."):tr("Ошибка загрузки файла.")}));if(!r.ok)throw Error(data.error);attached=data.file;draft.uploaded=attached;setDrafts(old=>old.map(d=>d.id===draft.id?{...d,uploaded:attached}:d));}
    files.push(attached!.id);
   }
   setProgress(tr("Отправка…"));const key=JSON.stringify([text.trim(),files]);if(pending.current?.key!==key)pending.current={id:!files.length&&sentDraft?sentDraft.id:uuid(),key};
   const result=await api('messages',{id:pending.current.id,text:text.trim(),files});
   if(!alive.current||currentAccount()!==user)return;
   try{acknowledgeDraft(user,sentDraft)}catch{setError(tr("Сообщение отправлено. Удалить локальный черновик не удалось."))}
   if(latestDraft.current?.id===sentDraft?.id){latestDraft.current=null;setTextDraft(null)}
   nearBottom.current=true;merge([result.message]);setDrafts([]);pending.current=null;void refreshStatus();textarea.current?.focus();
  }catch(e:any){if(alive.current)setError(e.message+tr(" Сообщение сохранено в форме — повторите отправку."));}finally{sendingRef.current=false;if(alive.current){setSending(false);setProgress('')}}
 }
 async function startRecording(){
  if(drafts.length>=5){setError(tr("Сначала отправьте или удалите одно из вложений."));return;}
  setMicPending(true);setError('');
  try{
   const media=await navigator.mediaDevices.getUserMedia({audio:true});if(!alive.current||!dialog.current?.open){media.getTracks().forEach(t=>t.stop());return;}
   stream.current=media;const mime=['audio/ogg;codecs=opus','audio/webm;codecs=opus','audio/mp4'].find(m=>MediaRecorder.isTypeSupported(m));
   const recording=new MediaRecorder(media,mime?{mimeType:mime}:undefined);recorder.current=recording;let chunks:Blob[]=[],bytes=0,tooLarge=false;
   recording.ondataavailable=e=>{if(e.data.size){bytes+=e.data.size;chunks.push(e.data);if(bytes>MAX_FILE){tooLarge=true;if(recording.state==='recording')recording.stop()}}};
   recording.onerror=()=>{setError(tr("Запись прервалась. Попробуйте ещё раз или прикрепите аудиофайл."));if(recording.state==='recording')recording.stop()};
   recording.onstop=()=>{media.getTracks().forEach(t=>t.stop());stream.current=null;if(recordTimer.current)clearInterval(recordTimer.current);if(!alive.current)return;setRecording(false);if(tooLarge){setError(tr("Запись превышает 20 МБ. Запишите более короткое сообщение."));return;}const type=recording.mimeType,ext=type.includes('ogg')?'ogg':type.includes('mp4')?'m4a':'webm';const file=new File(chunks,[tr("Голосовое"),new Date().toISOString().replace(/[:.]/g,'-')].join('-')+'.'+ext,{type});if(file.size)addFiles([file],'voice');chunks=[];};
   recording.start(1000);setRecording(true);setRecordSeconds(0);let seconds=0;recordTimer.current=setInterval(()=>{seconds++;setRecordSeconds(seconds);if(seconds>=300&&recording.state==='recording')recording.stop()},1000);
  }catch{stream.current?.getTracks().forEach(t=>t.stop());setError(tr("Разрешите доступ к микрофону в настройках браузера или прикрепите готовое голосовое сообщение."))}finally{setMicPending(false)}
 }
 const close=()=>{if(recording){recorder.current?.stop();}setOpen(false);const url=new URL(location.href);if(url.searchParams.has('support')){url.searchParams.delete('support');history.replaceState(null,'',url);}};
 const canRecord=typeof window!=='undefined'&&typeof MediaRecorder!=='undefined'&&!!navigator.mediaDevices?.getUserMedia;
 return <>
  <button className="icon-button support-indicator" aria-label={tr("Чат поддержки")+(status?.unread?': '+status.unread+tr(" непрочитанных"):'')} onClick={()=>setOpen(true)}><MessageCircle size={20}/>{!!status?.unread&&<span className="support-badge">{status.unread}</span>}</button>
  {notice&&!open&&!!status?.unread&&<div className="support-toast" role="status"><button onClick={()=>setOpen(true)}><MessageCircle size={20}/><span><strong>{tr("Ответ поддержки")}</strong>{tr("Открыть переписку")}</span></button><button aria-label={tr("Скрыть уведомление поддержки")} onClick={()=>setNotice(false)}><X size={18}/></button></div>}
  <dialog ref={dialog} className="support-dialog" aria-labelledby="support-title" onCancel={e=>{e.preventDefault();close()}}>
   <div className="support-header"><div className="support-avatar"><MessageCircle size={25}/></div><div><h2 id="support-title">{tr("Поддержка")}</h2><p>{tr("Команда «Созвучия»")}</p></div><button className="icon-button" aria-label={tr("Закрыть чат поддержки")} onClick={close}><X/></button></div>
   <div className="support-push">
    <Bell size={17}/>{pushState==='on'?<span>{tr("Уведомления об ответах включены")}</span>:pushState==='unsupported'?<span>{tr("Ответы появятся здесь. На iPhone установите приложение на экран «Домой» для уведомлений.")}</span>:pushState==='denied'?<span>{tr("Уведомления запрещены. Разрешите их в настройках браузера или приложения.")}</span>:<><span>{tr("Узнавайте об ответах, когда приложение закрыто")}</span><button onClick={enablePush} disabled={pushBusy||!online}>{pushBusy?tr("Подключение…"):tr("Включить")}</button></>}
   </div>
   <div ref={log} className="support-log" role="log" aria-label={tr("Переписка с поддержкой")} aria-live="polite" onScroll={()=>{const el=log.current;if(el)nearBottom.current=el.scrollHeight-el.clientHeight-el.scrollTop<100}}>
    {hasMore&&<button className="support-older" disabled={loading} onClick={older}>{loading?tr("Загрузка…"):tr("Предыдущие сообщения")}</button>}
    {!loaded&&<p className="support-empty">{online?tr("Загружаем переписку…"):tr("Для загрузки переписки нужен интернет.")}</p>}
    {loaded&&!messages.length&&<div className="support-welcome"><MessageCircle size={36}/><h3>{tr("Чем можем помочь?")}</h3><p>{tr("Опишите вопрос или запишите голосовое. При необходимости приложите скриншот, видео или документ.")}</p><small>{tr("Переписку видите только вы и поддержка. Ответ придёт сюда.")}</small></div>}
    {messages.map(m=><article key={m.id} className={'support-message '+m.role}><strong>{m.role==='user'?tr("Вы"):tr("Поддержка")}</strong>{m.text&&<MessageText text={m.text}/>}{m.files.map(f=><FileView key={f.id} file={f} user={user}/>)}<footer><time dateTime={new Date(m.createdAt).toISOString()}>{date(m.createdAt)}</time>{m.role==='user'&&<span>{m.delivery==='pending'?tr("Ожидает доставки"):tr("Доставлено")}</span>}</footer></article>)}
   </div>
   <div className="support-composer">
    {!online&&<p className="support-warning" role="status">{tr("Текст можно сохранить без интернета. Для отправки сообщения и вложений подключитесь к сети.")}</p>}
    {status?.enabled===false&&<p className="support-warning">{tr("Поддержка временно недоступна. Попробуйте позже.")}</p>}
    {error&&<div className="support-error" role="alert"><span>{tr(error)}</span><button aria-label={tr("Скрыть ошибку")} onClick={()=>setError('')}><X size={16}/></button></div>}
    {!!drafts.length&&<div className="support-drafts">{drafts.map(d=><div key={d.id} className="support-draft"><div><Paperclip size={16}/><span>{d.kind==='voice'?tr("Голосовое сообщение"):d.file.name}<small>{size(d.file.size)}</small></span><button aria-label={tr("Удалить вложение ")+d.file.name} disabled={sending} onClick={()=>{setDrafts(old=>old.filter(f=>f.id!==d.id));if(d.uploaded)void api('uploads/remove',{id:d.uploaded.id}).catch(()=>{})}}><X size={17}/></button></div>{d.kind==='voice'&&<DraftVoice file={d.file}/>}</div>)}</div>}
    {recording?<div className="support-recording" role="status"><Volume2 size={20}/><span>{tr("Запись ")}{Math.floor(recordSeconds/60)}:{String(recordSeconds%60).padStart(2,'0')}</span><button onClick={()=>recorder.current?.stop()}><Square size={16}/> {tr(" Закончить запись")}</button></div>:<label className="support-text-label"><span className="support-sr">{tr("Сообщение в поддержку")}</span><textarea ref={textarea} placeholder={tr("Напишите сообщение…")} aria-label={tr("Сообщение в поддержку")} rows={2} maxLength={12000} value={text} disabled={sending} onChange={e=>editText(e.target.value)} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();void send()}}}/></label>}
    <div className="support-actions"><input ref={input} className="support-sr" type="file" multiple aria-label={tr("Файлы для поддержки")} disabled={sending||recording} onChange={e=>{addFiles(Array.from(e.target.files||[]));e.target.value=''}}/><button className="icon-button" title={tr("Прикрепить файлы")} aria-label={tr("Прикрепить файлы")} disabled={sending||recording||drafts.length>=5} onClick={()=>input.current?.click()}><Paperclip size={21}/></button>{canRecord&&<button className="icon-button" title={tr("Записать голосовое")} aria-label={tr("Записать голосовое")} disabled={sending||recording||micPending} onClick={startRecording}><Mic size={21}/></button>}<small>{sending?progress:tr("Любые файлы до 20 МБ")}</small><button className="support-send" disabled={sending||recording||micPending||!online||status?.enabled===false||!text.trim()&&!drafts.length} onClick={send}>{sending?<LoaderCircle className="support-spinner" size={18}/>:<Send size={18}/>}<span>{sending?tr("Отправка"):tr("Отправить")}</span></button></div>
   </div>
  </dialog>
 </>;
}
