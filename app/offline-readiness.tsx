import React, {useEffect, useState} from 'react';
import {tr} from '@/lib/i18n.mjs';
import {listOwnerDocumentIds} from '@/lib/offline-documents.mjs';

export function OfflineReadiness({user,groups}:{user:string;groups:{id:string;owner:string}[]}) {
 const [copies,setCopies]=useState(0),[shell,setShell]=useState(false);
 const [retention,setRetention]=useState<'unavailable'|'available'|'pending'|'granted'|'denied'>('unavailable');
 useEffect(()=>{
  if(typeof navigator.storage?.persisted==='function'&&typeof navigator.storage.persist==='function'){
   void navigator.storage.persisted().then(granted=>setRetention(granted?'granted':'available')).catch(()=>{});
  }
 },[]);
 async function keepCopies(){
  setRetention('pending');
  try{setRetention(await navigator.storage.persist()?'granted':'denied');}catch{setRetention('denied');}
 }
 const owned=groups.filter(group=>group.owner===user);
 useEffect(()=>{
  let active=true;
  const check=async()=>{
   const ids=await listOwnerDocumentIds(user);
   if(active)setCopies(groups.filter(group=>group.owner===user&&ids.includes(group.id)).length);
  };
  void check();
  window.addEventListener('choir-offline-copy',check);
  return()=>{active=false;window.removeEventListener('choir-offline-copy',check);};
 },[user,groups]);
 useEffect(()=>{
  if(!navigator.serviceWorker)return;
  let active=true,port:MessagePort|undefined;
  const check=async()=>{
   const registration=await navigator.serviceWorker.ready;
   if(!active||!registration.active)return;
   port?.close();
   const channel=new MessageChannel();port=channel.port1;
   port.onmessage=event=>{if(active)setShell(event.data===true);channel.port1.close();};
   registration.active.postMessage('CHOIR_OFFLINE_READY',[channel.port2]);
  };
  void check().catch(()=>{});
  navigator.serviceWorker.addEventListener('controllerchange',check);
  return()=>{active=false;port?.close();navigator.serviceWorker.removeEventListener('controllerchange',check);};
 },[]);
 if(!owned.length)return null;
 return <section className="panel settings-card"><h2>{tr('Работа без интернета')}</h2>
  <p role="status">{shell&&copies===owned.length?tr('Приложение готово к работе без сети.'):tr('Для подготовки откройте приложение с интернетом.')}
   {' '}{tr('Коллективов на устройстве: {0} из {1}.',[copies,owned.length])}</p>
  {retention==='available'&&<button type="button" onClick={keepCopies}>{tr('Защитить данные от автоматической очистки')}</button>}
  {retention==='granted'&&<small>{tr('Браузер включил постоянное хранение данных сайта.')}</small>}
  {retention==='denied'&&<small role="status">{tr('Браузер использует обычное хранилище. При нехватке места он может очистить данные сайта.')}</small>}
 </section>;
}
