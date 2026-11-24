import ui1 from './locales/ui1.json' with {type:'json'};
import ui2 from './locales/ui2.json' with {type:'json'};
import help from './locales/help.json' with {type:'json'};
import other from './locales/other.json' with {type:'json'};
import extra from './locales/extra.json' with {type:'json'};
export const messages={...ui1,...ui2,...help,...other,...extra};
export const LANGUAGES=['ru','en','de'];
let language=typeof window!=='undefined'&&validBoot(window.CHOIR_LANGUAGE)?window.CHOIR_LANGUAGE:'ru',resolver=null;
function validBoot(value){return ['ru','en','de'].includes(value);}
const listeners=new Set();
export const validLanguage=value=>LANGUAGES.includes(value);
export const getLanguage=()=>resolver?.()||language;
export const setLocaleResolver=fn=>{resolver=fn;};
export const uiLocale=()=>({ru:'ru-RU',en:'en-GB',de:'de-DE'})[getLanguage()];
export function deviceLanguage(languages=typeof navigator==='undefined'?[]:navigator.languages?.length?navigator.languages:[navigator.language]){
 // Only the primary system language opts NEW visitors into English. German is manual.
 return String(languages?.[0]||'').toLowerCase().split('-')[0]==='en'?'en':'ru';
}
export const subscribeLanguage=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
export function setLanguage(value){if(!validLanguage(value))return;language=value;if(typeof document!=='undefined'){document.documentElement.lang=value;document.title=tr('Созвучие — учёт хора');document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content',tr('Созвучие'));}for(const fn of listeners)fn();}
export function tr(source,params=[],selected=getLanguage()){
 if(typeof source!=='string')return source;
 const key=source.trim(),entry=messages[key];
 let result=selected==='ru'?key:entry?.[selected]||key;
 if(!entry&&selected!=='ru'&&/[А-Яа-яЁё]/.test(key)){
  // Runtime API errors can contain IDs or counts. Match only complete, known templates.
  for(const [pattern,translations]of templates){const match=pattern.exec(key);if(match){result=translations[selected].replace(/\{(\d+)\}/g,(_,n)=>match[Number(n)+1]??'');break;}}
 }
 result=result.replace(/\{(\d+)\}/g,(match,n)=>params[n]===undefined?match:String(params[n]));
 return source.slice(0,source.length-source.trimStart().length)+result+source.slice(source.trimEnd().length);
}
const templates=Object.entries(messages).filter(([key])=>/\{\d+\}/.test(key)).map(([key,value])=>[new RegExp('^'+key.split(/\{\d+\}/).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('(.*?)')+'$'),value]);
// Only fixed application copy is passed here. Never apply this to account/choir data.
const configs=new WeakMap();
export function translated(value){if(!value||typeof value!=='object')return typeof value==='string'?tr(value):value;if(configs.has(value))return configs.get(value);const result=new Proxy(value,{get(target,key,receiver){const item=Reflect.get(target,key,receiver);return typeof item==='string'?tr(item):item&&typeof item==='object'?translated(item):item;}});configs.set(value,result);return result;}
export function voiceLabel(value){return ['Сопрано','Альт','Тенор','Бас'].includes(value)?tr(value):value;}
export function eventLabel(event){return event?.source==='regular'||String(event?.id||'').startsWith('regular:')?tr(event.title):event?.title;}
export function canonicalVoice(value){const input=String(value||'');const key=input.trim().toLocaleLowerCase();return ['Сопрано','Альт','Тенор','Бас'].find(voice=>[voice,messages[voice]?.en,messages[voice]?.de].some(label=>label?.toLocaleLowerCase()===key))||input;}
