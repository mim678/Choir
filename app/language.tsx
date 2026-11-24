'use client';
import React,{useState,useSyncExternalStore} from 'react';
import {getLanguage,setLanguage,subscribeLanguage,tr} from '@/lib/i18n.mjs';
import {accountFetch,currentAccount} from '@/lib/browser-session.mjs';
export const useLanguage=()=>useSyncExternalStore(subscribeLanguage,getLanguage,()=> 'ru');
export function rememberLanguage(value:string,account=''){
 setLanguage(value);
 try{localStorage.setItem(account?'choir:language:'+account:'choir:visitor-language',value);if(account)localStorage.setItem('choir:known-account','1');}catch{}
 document.cookie='choir_language='+value+'; Path=/; Max-Age=31536000; SameSite=Lax'+(location.protocol==='https:'?'; Secure':'');
}
export function LanguageSetting({account=false}:{account?:boolean}){
 const language=useLanguage(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function change(value:string){if(busy||value===language)return;setBusy(true);setError('');try{
  if(account){const r=await accountFetch('/api/preferences',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({language:value})});if(!r.ok)throw new Error();}
  rememberLanguage(value,account?currentAccount():'');
 }catch{setError(tr('Не удалось сохранить язык. Повторите попытку.'));}finally{setBusy(false);}}
 return <section className="panel settings-card language-settings"><label className="field"><span>{tr('Язык приложения')}</span><select aria-label={tr('Язык приложения')} value={language} disabled={busy} onChange={event=>void change(event.target.value)}><option value="ru">Русский</option><option value="en">English</option><option value="de">Deutsch</option></select></label>{account&&<p className="footnote">{tr('Язык сохраняется только для вашего аккаунта и применяется на всех ваших устройствах.')}</p>}{error&&<p role="alert">{tr(error)}</p>}</section>;
}
