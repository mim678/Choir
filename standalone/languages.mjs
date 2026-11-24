import {AsyncLocalStorage} from 'node:async_hooks';
import {getLanguage,setLocaleResolver,validLanguage,tr} from '../lib/i18n.mjs';
const localeStorage=new AsyncLocalStorage();
setLocaleResolver(()=>localeStorage.getStore()||'ru');
export const inLanguage=(language,fn)=>localeStorage.run(language,fn);
export function initializeLanguages(db){
 db.exec("CREATE TABLE IF NOT EXISTS account_preferences(account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,language TEXT NOT NULL CHECK(language IN ('ru','en','de')))");
}
export const accountLanguage=(db,id)=>db.prepare('SELECT language FROM account_preferences WHERE account_id=?').get(id)?.language||'ru';
export function requestLanguage(req,db,current){
 const user=current(req);if(user)return accountLanguage(db,user.userId);
 const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('choir_language='))?.slice(15);
 if(validLanguage(cookie))return cookie;
 const first=String(req.headers['accept-language']||'').split(',')[0].split(';')[0].trim().toLowerCase();
 return first==='en'||first.startsWith('en-')?'en':'ru';
}
export const saveLanguage=(db,id,language)=>db.prepare('INSERT INTO account_preferences(account_id,language) VALUES(?,?) ON CONFLICT(account_id) DO UPDATE SET language=excluded.language').run(id,language);
export async function localizeResponse(response,language){
 const type=response.headers.get('content-type')||'';
 if(type.includes('application/json')&&!response.ok){const data=await response.json();if(typeof data.error==='string')data.error=tr(data.error,[],language);return Response.json(data,{status:response.status,headers:response.headers});}
 return response;
}
