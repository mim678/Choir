import {outboxPrefix} from '@/lib/offline-outbox.mjs';
import {useEditorDraft,type EditorScope} from './editor-draft';
import {useEffect,useRef,useState} from 'react';
import {formatSongTitle} from '@/lib/song-title-format.mjs';

export type Piece={id:string;title:string;rehearsedBy:string;conductedBy:string};
export type Meeting={eventId?:string;time?:string;eventStatus?:string;eventReason?:string;id:string;date:string;kind:'service'|'rehearsal';label:string;participation:string;notes:string;items:Piece[];version?:number;source?:{sheet:string;dateCell:string;rows:{cell:string;text:string}[];warnings:string[]}};
type Command=(type:string,payload:any)=>Promise<boolean>;

function savePayload(snapshot:Meeting){
 const meeting={...snapshot,items:snapshot.items.filter(i=>i.title.trim()).map(i=>({...i,title:formatSongTitle(i.title),rehearsedBy:i.rehearsedBy.trim(),conductedBy:i.conductedBy.trim()}))};
 return {meeting,beforeVersion:snapshot.version??null};
}
export function useRepertoireAutosave(command:Command,busy:boolean,onDirtyChange:(value:boolean)=>void,scope:EditorScope|undefined,getBase:(draft:Meeting)=>Meeting|null,onRestore:(draft:Meeting)=>void){
 const [draft,setDraft]=useState<Meeting|null>(null),[dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[failed,setFailed]=useState(false);
 const current=useRef(draft),changed=useRef(false),generation=useRef(0),pending=useRef<Promise<boolean>|null>(null);
 const [deleting,setDeleting]=useState(false),[deleteFailed,setDeleteFailed]=useState(false),removing=useRef(false),deleteFailure=useRef(false);
 const context=useRef({command,busy,onDirtyChange});context.current={command,busy,onDirtyChange};
 const base=useRef<Meeting|null>(null),committed=useRef<Meeting|null>(null);
 const backup=useEditorDraft<Meeting>(scope,'repertoireSave',(value,original)=>{
  current.current=value;base.current=original;setDraft(value);generation.current++;mark(true);onRestore(value);
 });
 function mark(value:boolean){changed.current=value;setDirty(value);context.current.onDirtyChange(value)}
 function replace(next:Meeting|null){backup.clear();base.current=next&&next.version!==undefined?(getBase(next)||next):null;current.current=next;setDraft(next);generation.current++;mark(false);setFailed(false);deleteFailure.current=false;setDeleteFailed(false)}
 function edit(next:Meeting){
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
   return flush();
  }
  const snapshot=current.current,revision=generation.current,payload=savePayload(snapshot);
  if(!payload)return false;
  const row=backup.row.current;
  const outgoing=row?{...payload,_editorBase:base.current,_editorCommandId:row.id}:payload;
  setSaving(true);setFailed(false);
  const request=(async()=>{
   try{
    const result=context.current.command('repertoireSave',outgoing);
    if(scope&&row&&localStorage.getItem(outboxPrefix(scope.user)+row.id))committed.current={...payload.meeting,version:(snapshot.version||0)+1};
    if(!await result){setFailed(true);return false}
    if(current.current?.id===snapshot.id){
     // Keep newer typing and empty input rows; only advance the acknowledged version.
     current.current={...current.current,version:(snapshot.version||0)+1};setDraft(current.current);
     base.current={...payload.meeting,version:current.current.version};
     if(generation.current===revision){backup.clear();mark(false)}
     else backup.save(current.current,base.current,savePayload(current.current),backup.row.current?.id);
    }
    return true;
   }catch{setFailed(true);return false}
  })();
  pending.current=request;
  let ok:boolean;
  try{ok=await request}finally{pending.current=null;committed.current=null;setSaving(false)}
  // Navigation must wait for every edit, including input received during the request.
  return ok?flush():false;
 }
 async function remove():Promise<boolean>{
  if(removing.current)return false;
  removing.current=true;setDeleting(true);
  const reject=()=>{deleteFailure.current=true;setDeleteFailed(true);setFailed(true);return false};
  try{
   // Cancel unsent edits, let an in-flight save settle, then delete its new version.
   if(pending.current&&!await pending.current)return false;
   if(context.current.busy)await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
   if(context.current.busy)return reject();
   const meeting=current.current;if(!meeting)return true;
   if(!await context.current.command('repertoireDelete',{meetingId:meeting.id,beforeVersion:meeting.version??null,eventId:meeting.eventId,date:meeting.date}))return reject();
   replace(null);return true;
  }catch{return reject()}finally{removing.current=false;setDeleting(false)}
 }
 const flushRef=useRef(flush);flushRef.current=flush;
 useEffect(()=>{
  if(!dirty||saving||failed||busy||deleting)return;
  const timer=setTimeout(()=>void flushRef.current(),450);
  return()=>clearTimeout(timer);
 },[draft,dirty,saving,failed,busy,deleting]);
 useEffect(()=>{
  const online=()=>{if(!deleteFailure.current){setFailed(false);void flushRef.current()}};
  const hidden=()=>{if(document.visibilityState==='hidden')void flushRef.current()};
  const closing=()=>{if(changed.current)void flushRef.current()};
  const warn=(e:BeforeUnloadEvent)=>{if(changed.current){closing();if(!scope){e.preventDefault();e.returnValue=''}}};
  window.addEventListener('online',online);window.addEventListener('pagehide',closing);window.addEventListener('beforeunload',warn);document.addEventListener('visibilitychange',hidden);
  return()=>{window.removeEventListener('online',online);window.removeEventListener('pagehide',closing);window.removeEventListener('beforeunload',warn);document.removeEventListener('visibilitychange',hidden)};
 },[]);
 return {draft,current,dirty,saving,failed,deleting,deleteFailed,replace,edit,flush,remove};
}
