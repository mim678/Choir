import ui1 from './locales/ui1.json' with {type:'json'};
import ui2 from './locales/ui2.json' with {type:'json'};
import help from './locales/help.json' with {type:'json'};
import other from './locales/other.json' with {type:'json'};
import extra from './locales/extra.json' with {type:'json'};
import orchestra from './locales/orchestra.json' with {type:'json'};
import collectiveOptions from './locales/collective-options.json' with {type:'json'};
import otherGroup from './locales/other-group.json' with {type:'json'};
import children from './locales/children.json' with {type:'json'};
import youth from './locales/youth.json' with {type:'json'};
import {collectiveType} from './collective-type.mjs';
export const messages={...ui1,...ui2,...help,...other,...extra,...collectiveOptions};
const neutralCopy={...orchestra,...otherGroup};
const groupCopy=new Map([
 ['orchestra',orchestra],['other',neutralCopy],
 ['children',{...neutralCopy,...children}],['youth',{...neutralCopy,...youth}],
]);
export const LANGUAGES=['ru','en','de'];
let language=typeof window!=='undefined'&&validBoot(window.CHOIR_LANGUAGE)?window.CHOIR_LANGUAGE:'ru',resolver=null;
function validBoot(value){return ['ru','en','de'].includes(value);}
const listeners=new Set();
let presentationType='choir';
export const getCollectiveType=()=>presentationType;
function updatePresentation(){
 if(typeof document==='undefined')return;
 document.title=tr('Созвучие — учёт хора');
 document.querySelector('link[rel="manifest"]')?.setAttribute('href',presentationType==='choir'?'/manifest.webmanifest':'/manifest.webmanifest?collectiveType='+presentationType);
}
// Only the active browser workspace selects presentation. Server requests keep
// their existing wording; no collective state is shared between requests.
export function setCollectiveType(value){presentationType=collectiveType(value);updatePresentation();}
// PDF generation is synchronous. Bind its wording to the captured archive,
// even when the user changed the selected collective while fonts were loading.
export function withCollectiveType(value,fn){const before=presentationType;presentationType=collectiveType(value);try{return fn();}finally{presentationType=before;}}
export const validLanguage=value=>LANGUAGES.includes(value);
export const getLanguage=()=>resolver?.()||language;
export const setLocaleResolver=fn=>{resolver=fn;};
export const uiLocale=()=>({ru:'ru-RU',en:'en-GB',de:'de-DE'})[getLanguage()];
export function deviceLanguage(languages=typeof navigator==='undefined'?[]:navigator.languages?.length?navigator.languages:[navigator.language]){
 // Only the primary system language opts NEW visitors into English. German is manual.
 return String(languages?.[0]||'').toLowerCase().split('-')[0]==='en'?'en':'ru';
}
export const subscribeLanguage=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
export function setLanguage(value){if(!validLanguage(value))return;language=value;if(typeof document!=='undefined'){document.documentElement.lang=value;updatePresentation();document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content',tr('Созвучие'));}for(const fn of listeners)fn();}
const copy=(key,selected,type)=>groupCopy.get(type)?.[key]?.[selected]|| (selected==='ru'?key:messages[key]?.[selected]||key);
export function tr(source,params=[],selected=getLanguage(),type=getCollectiveType()){
 if(typeof source!=='string')return source;
 const key=source.trim(),entry=messages[key];
 let result=copy(key,selected,type);
 // Localize known server error templates without rewriting captured names,
 // titles, or arbitrary user-entered text. Never run word replacements on data.
 if(!entry&&groupCopy.has(type)){
  const {aliases,patterns}=translatedErrors(type);
  const alias=aliases.get(key);
  if(alias)result=copy(alias,selected,type);
  else for(const [pattern,original]of patterns){const match=pattern.exec(key);if(match){result=copy(original,selected,type).replace(/\{(\d+)\}/g,(_,n)=>match[Number(n)+1]??'');break;}}
 }
 if(result===key&&!entry&&selected!=='ru'&&/[А-Яа-яЁё]/.test(key)){
  // Runtime API errors can contain IDs or counts. Match only complete, known templates.
  for(const [pattern,translations]of templates){const match=pattern.exec(key);if(match){result=translations[selected].replace(/\{(\d+)\}/g,(_,n)=>match[Number(n)+1]??'');break;}}
 }
 result=result.replace(/\{(\d+)\}/g,(match,n)=>params[n]===undefined?match:String(params[n]));
 return source.slice(0,source.length-source.trimStart().length)+result+source.slice(source.trimEnd().length);
}
const templates=Object.entries(messages).filter(([key])=>/\{\d+\}/.test(key)).map(([key,value])=>[new RegExp('^'+key.split(/\{\d+\}/).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('(.*?)')+'$'),value]);
// API errors may arrive already localized. Index each group's fixed text on demand.
const errorIndexes=new Map();
function translatedErrors(type){
 if(errorIndexes.has(type))return errorIndexes.get(type);
 const keys=Object.keys(groupCopy.get(type));
 const aliases=new Map(keys.flatMap(key=>Object.values(messages[key]||{}).map(value=>[value,key])));
 const patterns=keys.filter(key=>/\{\d+\}/.test(key)).flatMap(key=>[key,...Object.values(messages[key]||{})].map(value=>[new RegExp('^'+value.split(/\{\d+\}/).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('(.*?)')+'$'),key]));
 const index={aliases,patterns};errorIndexes.set(type,index);return index;
}
// Only fixed application copy is passed here. Never apply this to account/choir data.
const configs=new WeakMap();
export function translated(value){if(!value||typeof value!=='object')return typeof value==='string'?tr(value):value;if(configs.has(value))return configs.get(value);const result=new Proxy(value,{get(target,key,receiver){const item=Reflect.get(target,key,receiver);return typeof item==='string'?tr(item):item&&typeof item==='object'?translated(item):item;}});configs.set(value,result);return result;}
const usesVoiceParts=()=>presentationType==='choir'||presentationType==='orchestra';
export function voiceLabel(value){return usesVoiceParts()&& ['Сопрано','Альт','Тенор','Бас'].includes(value)?tr(value):value;}
export function eventLabel(event){
 if(getCollectiveType()!=='choir'&&getCollectiveType()!=='orchestra'&&['Спевка','Собрание','Выступление'].includes(event?.systemTitle))return tr(event.systemTitle);
 return event?.source==='regular'||String(event?.id||'').startsWith('regular:')?tr(event.title):event?.title;
}
export function canonicalVoice(value){const input=String(value||'');if(!usesVoiceParts())return input;const key=input.trim().toLocaleLowerCase();return ['Сопрано','Альт','Тенор','Бас'].find(voice=>[voice,messages[voice]?.en,messages[voice]?.de].some(label=>label?.toLocaleLowerCase()===key))||input;}
