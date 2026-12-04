import {outboxPrefix} from '@/lib/offline-outbox.mjs';
import {useEditorDraft,type EditorScope} from './editor-draft';
import {useEffect,useRef,useState} from 'react';
import {singingSong} from '@/lib/common-singing.mjs';

export type SingingItem={id:string;value:string;regent:string;pianist:string};
export type SingingDay={id:string;date:string;regent:string;pianist:string;items:SingingItem[];version?:number};
type Command=(type:string,payload:any)=>Promise<boolean>;

// One request at a time. Edits made during a request remain in the draft and
// use the acknowledged version in the next request, without replacing inputs.
function savePayload(snapshot:SingingDay){
 if(snapshot.items.some(i=>{const song=singingSong(i.value);return i.value.trim()&&song.number&&!song.title}))return null;
 return {day:{...snapshot,items:snapshot.items.filter(i=>i.value.trim()).map(i=>({...i,value:singingSong(i.value).value}))},beforeVersion:snapshot.version??null};
}
export function useSingingAutosave(command:Command,busy:boolean,onDirtyChange:(value:boolean)=>void,scope:EditorScope|undefined,getBase:(draft:SingingDay)=>SingingDay|null,onRestore:(draft:SingingDay)=>void){
 const [draft,setDraft]=useState<SingingDay|null>(null),[dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[failed,setFailed]=useState(false);
 const current=useRef(draft),changed=useRef(false),generation=useRef(0),pending=useRef<Promise<boolean>|null>(null);
 const [deleting,setDeleting]=useState(false),[deleteFailed,setDeleteFailed]=useState(false),removing=useRef(false),deleteFailure=useRef(false);
 const context=useRef({command,busy,onDirtyChange});context.current={command,busy,onDirtyChange};
 const base=useRef<SingingDay|null>(null),committed=useRef<SingingDay|null>(null);
 const backup=useEditorDraft<SingingDay>(scope,'singingSave',(value,original)=>{
  current.current=value;base.current=original;setDraft(value);generation.current++;mark(true);onRestore(value);
 });
 function mark(value:boolean){changed.current=value;setDirty(value);context.current.onDirtyChange(value)}
 function replace(next:SingingDay|null){backup.clear();base.current=next&&next.version!==undefined?(getBase(next)||next):null;current.current=next;setDraft(next);generation.current++;mark(false);setFailed(false);deleteFailure.current=false;setDeleteFailed(false)}
 function edit(next:SingingDay){
  // The previous save may already be in the durable journal while its
  // IndexedDB mirror is still being written. A newer crash draft follows it.
  const prior=committed.current||base.current;
  const recoverable=committed.current?{...next,version:committed.current.version}:next;
  backup.save(recoverable,prior,savePayload(recoverable));
  current.current=next;setDraft(next);generation.current++;mark(true);setFailed(false);deleteFailure.current=false;setDeleteFailed(false);
 }
 async function flush():Promise<boolean>{
  if(removing.current||deleteFailure.current)return false;
  if(pending.current){if(!await pending.current)return false;return flush()}
  if(!changed.current||!current.current)return true;
  // The parent releases its mutation lock before React paints busy=false.
  if(context.current.busy){
   await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
   if(context.current.busy)return false;
   // Another blur may have started a request while we waited for the paint.
   return flush();
  }
  const snapshot=current.current,revision=generation.current,payload=savePayload(snapshot);
  if(!payload)return false;
  const row=backup.row.current;
  const outgoing=row?{...payload,_editorBase:base.current,_editorCommandId:row.id}:payload;
  setSaving(true);setFailed(false);
  const request=(async()=>{
   try{
    const result=context.current.command('singingSave',outgoing);
    if(scope&&row&&localStorage.getItem(outboxPrefix(scope.user)+row.id))committed.current={...payload.day,version:(snapshot.version||0)+1};
    if(!await result){setFailed(true);return false}
    if(current.current?.id===snapshot.id){
     current.current={...current.current,version:(snapshot.version||0)+1};setDraft(current.current);
     base.current={...payload.day,version:current.current.version};
     if(generation.current===revision){backup.clear();mark(false)}
     else backup.save(current.current,base.current,savePayload(current.current),backup.row.current?.id);
    }
    return true;
   }catch{setFailed(true);return false}
  })();
  pending.current=request;
  try{return await request}finally{pending.current=null;committed.current=null;setSaving(false)}
 }
 async function remove():Promise<boolean>{
  if(removing.current)return false;
  removing.current=true;setDeleting(true);
  const reject=()=>{deleteFailure.current=true;setDeleteFailed(true);setFailed(true);return false};
  try{
   // Let an already sent save settle, but cancel unsent edits (including invalid input).
   if(pending.current&&!await pending.current)return false;
   if(context.current.busy)await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
   if(context.current.busy)return reject();
   const service=current.current;if(!service)return true;
   if(service.version!==undefined&&!await context.current.command('singingDelete',{serviceId:service.id,beforeVersion:service.version}))return reject();
   replace(null);return true;
  }catch{return reject()}finally{removing.current=false;setDeleting(false)}
 }
 const flushRef=useRef(flush);flushRef.current=flush;
 useEffect(()=>{
  if(!dirty||saving||failed||busy)return;
  const timer=setTimeout(()=>void flushRef.current(),450);
  return()=>clearTimeout(timer);
 },[draft,dirty,saving,failed,busy]);
 useEffect(()=>{
  const online=()=>{if(!deleteFailure.current){setFailed(false);void flushRef.current()}};
  const hidden=()=>{if(document.visibilityState==='hidden')void flushRef.current()};
  const closing=()=>{if(changed.current)void flushRef.current()};
  const warn=(e:BeforeUnloadEvent)=>{if(changed.current){closing();if(!scope){e.preventDefault();e.returnValue=''}}};
  window.addEventListener('online',online);window.addEventListener('pagehide',closing);window.addEventListener('beforeunload',warn);document.addEventListener('visibilitychange',hidden);
  return()=>{window.removeEventListener('online',online);window.removeEventListener('pagehide',closing);window.removeEventListener('beforeunload',warn);document.removeEventListener('visibilitychange',hidden);if(changed.current)context.current.onDirtyChange(false)};
 },[]);
 return {draft,current,dirty,saving,failed,deleting,deleteFailed,replace,edit,flush,remove};
}
