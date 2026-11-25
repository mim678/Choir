'use client';
import {tr,translated,uiLocale} from '@/lib/i18n.mjs';

import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {Download,Music2,X} from 'lucide-react';

type InstallEvent=Event&{prompt:()=>Promise<{outcome:'accepted'|'dismissed'}>};
const APP_MODES=['standalone','minimal-ui','window-controls-overlay'];
const runningAsApp=()=>APP_MODES.some(mode=>window.matchMedia(`(display-mode: ${mode})`).matches)||(navigator as Navigator&{standalone?:boolean}).standalone===true;
const canOfferInstall=()=>{const params=new URL(location.href).searchParams;return !params.has('support')&&!params.has('share');};
const InstallContext=createContext({isApp:false,requestInstall:()=>{}});
export const usePwaInstall=()=>useContext(InstallContext);

export function PwaInstallProvider({children}:{children:React.ReactNode}){
 const [isApp,setIsApp]=useState(false),[open,setOpen]=useState(false),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[platform,setPlatform]=useState('desktop'),[message,setMessage]=useState('');
 const deferred=useRef<InstallEvent|null>(null),dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const ua=navigator.userAgent;
  setPlatform(/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)?'ios':/Android/i.test(ua)?'android':'desktop');
  const app=runningAsApp();setIsApp(app);setOpen(!app&&canOfferInstall());
  const onPrompt=(event:Event)=>{event.preventDefault();if(runningAsApp()||!canOfferInstall())return;deferred.current=event as InstallEvent;setAvailable(true);};
  const onInstalled=()=>{deferred.current=null;setAvailable(false);setIsApp(true);setOpen(false);};
  const onDisplayChange=()=>{const app=runningAsApp();setIsApp(app);if(app){setOpen(false);deferred.current=null;setAvailable(false);}};
  const onPageShow=(event:PageTransitionEvent)=>{if(event.persisted){const app=runningAsApp();setIsApp(app);setOpen(!app&&canOfferInstall());}};
  const modes=APP_MODES.map(mode=>window.matchMedia(`(display-mode: ${mode})`));
  modes.forEach(mode=>mode.addEventListener('change',onDisplayChange));
  window.addEventListener('beforeinstallprompt',onPrompt);
  window.addEventListener('appinstalled',onInstalled);
  window.addEventListener('pageshow',onPageShow);
  return()=>{modes.forEach(mode=>mode.removeEventListener('change',onDisplayChange));window.removeEventListener('beforeinstallprompt',onPrompt);window.removeEventListener('appinstalled',onInstalled);window.removeEventListener('pageshow',onPageShow);};
 },[]);
 useEffect(()=>{
  const node=dialog.current;if(!node)return;
  if(open&&!isApp){if(!node.open)node.showModal();}else if(node.open)node.close();
 },[open,isApp]);
 async function requestInstall(){
  if(isApp||runningAsApp()||busy||!canOfferInstall())return;
  setMessage('');setOpen(true);
  const event=deferred.current;if(!event)return;
  // Each browser event can be prompted only once, including after dismissal.
  deferred.current=null;setAvailable(false);setBusy(true);
  try{const result=await event.prompt();if(result.outcome==='accepted')setOpen(false);}
  catch{setMessage(tr("Не удалось открыть установку. Воспользуйтесь меню браузера по инструкции ниже."));}
  finally{setBusy(false);}
 }
 return <InstallContext.Provider value={{isApp,requestInstall}}>{children}
  <dialog ref={dialog} className="pwa-install-dialog" aria-labelledby="pwa-install-title" aria-describedby="pwa-install-description" onCancel={()=>setOpen(false)}>
   <button className="icon-button pwa-install-close" aria-label={tr("Закрыть уведомление об установке")} onClick={()=>setOpen(false)} autoFocus><X size={22}/></button>
   <div className="pwa-install-icon" aria-hidden="true"><Music2 size={32}/></div>
   <p className="eyebrow">{tr("Созвучие всегда под рукой")}</p>
   <h2 id="pwa-install-title">{tr("Установите приложение")}</h2>
   <p id="pwa-install-description">{tr("Добавьте «Созвучие» на главный экран, чтобы открывать хор одним нажатием.")}</p>
   {available&&<button className="primary pwa-install-action" disabled={busy} onClick={requestInstall}><Download size={20}/> {tr(" Установить приложение")}</button>}
   {busy&&<p role="status">{tr("Подтвердите установку в окне браузера.")}</p>}
   {message&&<p role="alert">{message}</p>}
   <div className="pwa-install-help">
    <strong>{available?tr("Можно также установить через меню"):tr("Как установить")}</strong>
    {platform==='ios'?<p>{tr("Откройте сайт в Safari, нажмите «Поделиться», затем «На экран Домой» и «Добавить». Если есть переключатель «Открывать как веб-приложение», включите его.")}</p>:platform==='android'?<p>{tr("В меню браузера нажмите «Установить приложение» или «Добавить на главный экран» и подтвердите. Если пункта нет, откройте сайт в Chrome.")}</p>:<p>{tr("В Chrome или Edge нажмите значок установки в адресной строке либо выберите «Установить приложение» в меню браузера. В Safari на Mac выберите «Файл» → «Добавить в Dock».")}</p>}
   </div>
   <p className="pwa-install-footnote">{tr("Уже установили? Открывайте «Созвучие» через значок приложения — там это уведомление не появится.")}</p>
  </dialog>
 </InstallContext.Provider>;
}
