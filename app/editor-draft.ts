import {useEffect,useRef} from 'react';
import {currentAccount,matchesOfflineAccount} from '@/lib/browser-session.mjs';

export type EditorScope={user:string;choirId:string};
type Kind='repertoireSave'|'singingSave';
type DraftRow<T>={
 scope:EditorScope;kind:Kind;id:string;edited:number;draft:T;base:T|null;
 payload:Record<string,unknown>|null;
};
type Recover=(choirId:string,commandId:string,kind:Kind,payload:Record<string,unknown>)=>Promise<boolean>;
const accountPrefix=(user:string)=>'choir:editor-draft:'+encodeURIComponent(user)+':';
const groupPrefix=({user,choirId}:EditorScope)=>accountPrefix(user)+encodeURIComponent(choirId)+':';
const signedIn=(user:string)=>currentAccount()===user&&matchesOfflineAccount(user);
const activeKeys=new Set<string>();
function read<T>(key:string):DraftRow<T>|null{
 try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}
}
// Never adopt a draft that a different tab is still editing.
async function ifAbandoned(key:string,work:()=>Promise<void>){
 if(activeKeys.has(key))return;
 if(navigator.locks){await navigator.locks.request(key,{ifAvailable:true},lock=>lock?work():undefined);return;}
 // Older browsers have no cross-tab locks. Only the writing tab recovers
 // recent drafts there. The command ID still deduplicates an eventual replay.
 const row=read(key);
 if(row&&(sessionStorage.getItem(key)||Date.now()-row.edited>30_000))await work();
}
export async function recoverEditorDrafts(user:string,recover:Recover){
 for(const key of Object.keys(localStorage).filter(k=>k.startsWith(accountPrefix(user)))){
  if(!signedIn(user))return;
  await ifAbandoned(key,async()=>{
   const row=read(key);
   if(!row?.payload||row.scope.user!==user||!signedIn(user))return;
   if(await recover(row.scope.choirId,row.id,row.kind,row.payload)&&read(key)?.id===row.id){
    localStorage.removeItem(key);sessionStorage.removeItem(key);
   }
  });
 }
}
export function clearEditorDrafts(user:string,choirId:string){
 for(const key of Object.keys(localStorage).filter(k=>k.startsWith(groupPrefix({user,choirId}))))localStorage.removeItem(key);
}

export function useEditorDraft<T>(scope:EditorScope|undefined,kind:Kind,restore:(draft:T,base:T|null)=>void){
 const keyRef=useRef(''),rowRef=useRef<DraftRow<T>|null>(null),restoreRef=useRef(restore);
 restoreRef.current=restore;
 const user=scope?.user,choirId=scope?.choirId;
 useEffect(()=>{
  if(!user||!choirId||!signedIn(user))return;
  let live=true,release:()=>void=()=>{};
  const prefix=groupPrefix({user,choirId})+kind+':';
  const key=prefix+crypto.randomUUID();keyRef.current=key;activeKeys.add(key);
  if(navigator.locks){
   const closed=new Promise<void>(resolve=>{release=resolve});
   void navigator.locks.request(key,()=>closed).catch(()=>{});
  }
  // Incomplete entries (for example an unfinished song number) are restored
  // in the editor. Valid drafts can also be recovered at workspace startup.
  const candidates=Object.keys(localStorage).filter(k=>k.startsWith(prefix)&&k!==key)
   .sort((a,b)=>(read(b)?.edited||0)-(read(a)?.edited||0));
  void (async()=>{
   for(const old of candidates){
    await ifAbandoned(old,async()=>{
     const row=read<T>(old);
     if(!row||!live||rowRef.current||!signedIn(user))return;
     localStorage.setItem(key,JSON.stringify(row));rowRef.current=row;
     localStorage.removeItem(old);sessionStorage.removeItem(old);
     restoreRef.current(row.draft,row.base);
    });
    if(!live||rowRef.current)return;
   }
  })().catch(()=>{});
  return()=>{live=false;release();activeKeys.delete(key);keyRef.current='';rowRef.current=null;};
 },[user,choirId,kind]);
 function save(draft:T,base:T|null,payload:Record<string,unknown>|null,previousId?:string){
  const key=keyRef.current;
  if(!key||!scope||!signedIn(scope.user))return null;
  const row={scope,kind,id:previousId||crypto.randomUUID(),edited:Date.now(),draft,base,payload:payload&&{...payload,_editorBase:base}};
  rowRef.current=row;
  try{localStorage.setItem(key,JSON.stringify(row));if(!navigator.locks)sessionStorage.setItem(key,'1')}catch{/* The main command reports exhausted storage. */}
  return row;
 }
 function clear(){
  if(keyRef.current){localStorage.removeItem(keyRef.current);sessionStorage.removeItem(keyRef.current);}
  rowRef.current=null;
 }
 return {save,clear,row:rowRef};
}
