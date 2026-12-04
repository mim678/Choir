// Bind requests to the account displayed by this tab, even if another tab changes
// the shared session cookie. Never cache a response from a different login.
let account='',generation=0,ended=false;
export const currentAccount=()=>ended?'':account;
export function setAccountScope(id){account=id;generation++;ended=false;}
const changed=()=>Object.assign(new Error('Аккаунт изменился. Обновите страницу.'),{status:401});
export function endAccountSession(){
 if(ended)return;
 ended=true;generation++;
 if(typeof window!=='undefined')window.dispatchEvent(new Event('choir-session-ended'));
}
export function checkAccountResponse(status,expected){
 if(ended||expected!==account)throw changed();
 if(expected&&status===401){endAccountSession();throw changed();}
}
export async function accountFetch(path,options={}){
 if(ended)throw changed();
 const expected=account,version=generation,headers=new Headers(options.headers);
 if(expected)headers.set('X-Choir-Account',expected);
 const response=await fetch(path,{...options,headers});
 if(version!==generation)throw changed();
 checkAccountResponse(response.status,expected);
 return response;
}

// Old installations can already have an offline copy before their first login
// with the marker-aware server. A marker never grants access to a new account.
export function matchesOfflineAccount(user){
 if(typeof window==='undefined'||!window.CHOIR_LOCAL)return true;
 const marker=document.cookie.split(';').map(value=>value.trim()).find(value=>value.startsWith('choir_offline_account='));
 return marker===undefined||marker==='choir_offline_account='+encodeURIComponent(user);
}
// The HttpOnly session can be revoked only when the browser reaches the
// server. This scoped marker closes the local workspace immediately and makes
// the next request with this specific account's cookie revoke its session.
export function markOfflineSignout(user){
 if(!user||!window.CHOIR_LOCAL||!matchesOfflineAccount(user))return false;
 const marker='choir_offline_account=local-signout.'+encodeURIComponent(user);
 document.cookie=marker+'; Path=/; SameSite=Lax; Max-Age=34560000'+(location.protocol==='https:'?'; Secure':'');
 return document.cookie.split(';').some(cookie=>cookie.trim()===marker);
}
export function lastOfflineAccount(){
 const user=localStorage.getItem('choir:last-user')||'';
 if(user&&!matchesOfflineAccount(user)){
  localStorage.removeItem('choir:last-user');
  return '';
 }
 return user;
}
