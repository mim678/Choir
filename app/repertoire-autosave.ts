import {useEffect,useRef,useState} from 'react';
import {formatSongTitle} from '@/lib/song-title-format.mjs';

export type Piece={id:string;title:string;rehearsedBy:string;conductedBy:string};
export type Meeting={eventId?:string;time?:string;eventStatus?:string;eventReason?:string;id:string;date:string;kind:'service'|'rehearsal';label:string;participation:string;notes:string;items:Piece[];version?:number;source?:{sheet:string;dateCell:string;rows:{cell:string;text:string}[];warnings:string[]}};
type Command=(type:string,payload:any)=>Promise<boolean>;

export function useRepertoireAutosave(command:Command,busy:boolean,onDirtyChange:(value:boolean)=>void){
 const [draft,setDraft]=useState<Meeting|null>(null),[dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[failed,setFailed]=useState(false);
 const current=useRef(draft),changed=useRef(false),generation=useRef(0),pending=useRef<Promise<boolean>|null>(null);
 const [deleting,setDeleting]=useState(false),[deleteFailed,setDeleteFailed]=useState(false),removing=useRef(false),deleteFailure=useRef(false);
 const context=useRef({command,busy,onDirtyChange});context.current={command,busy,onDirtyChange};
 function mark(value:boolean){changed.current=value;setDirty(value);context.current.onDirtyChange(value)}
 function replace(next:Meeting|null){current.current=next;setDraft(next);generation.current++;mark(false);setFailed(false);deleteFailure.current=false;setDeleteFailed(false)}
 function edit(next:Meeting){current.current=next;setDraft(next);generation.current++;mark(true);setFailed(false);deleteFailure.current=false;setDeleteFailed(false)}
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
  const snapshot=current.current,revision=generation.current;
  const next={...snapshot,items:snapshot.items.filter(i=>i.title.trim()).map(i=>({...i,title:formatSongTitle(i.title),rehearsedBy:i.rehearsedBy.trim(),conductedBy:i.conductedBy.trim()}))};
  setSaving(true);setFailed(false);
  const request=(async()=>{
   try{
    if(!await context.current.command('repertoireSave',{meeting:next,beforeVersion:snapshot.version??null})){setFailed(true);return false}
    if(current.current?.id===snapshot.id){
     // Keep newer typing and empty input rows; only advance the acknowledged version.
     current.current={...current.current,version:(snapshot.version||0)+1};setDraft(current.current);
     if(generation.current===revision)mark(false);
    }
    return true;
   }catch{setFailed(true);return false}
  })();
  pending.current=request;
  let ok:boolean;
  try{ok=await request}finally{pending.current=null;setSaving(false)}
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
  const warn=(e:BeforeUnloadEvent)=>{if(changed.current){void flushRef.current();e.preventDefault();e.returnValue=''}};
  window.addEventListener('online',online);window.addEventListener('beforeunload',warn);document.addEventListener('visibilitychange',hidden);
  return()=>{window.removeEventListener('online',online);window.removeEventListener('beforeunload',warn);document.removeEventListener('visibilitychange',hidden)};
 },[]);
 return {draft,current,dirty,saving,failed,deleting,deleteFailed,replace,edit,flush,remove};
}
