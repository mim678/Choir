// Each revision has a separate key. A late acknowledgement can only remove
// the text actually sent, even when two tabs edit the same restored draft.
export const supportDraftPrefix = user => 'choir:support-draft:'+encodeURIComponent(user)+':';
export const supportCursorKey = user => 'choir:support-cursor:'+encodeURIComponent(user);

export function restoreDraft(user) {
 const prefix=supportDraftPrefix(user);
 const selected=sessionStorage.getItem(supportCursorKey(user));
 if(selected==='')return null;
 if(selected){
  const raw=localStorage.getItem(prefix+selected);
  if(raw)return JSON.parse(raw);
 }
 let latest=null;
 for(const key of Object.keys(localStorage)){
  if(!key.startsWith(prefix))continue;
  const raw=localStorage.getItem(key);
  if(!raw)continue;
  const draft=JSON.parse(raw);
  if(!latest||draft.at>latest.at)latest=draft;
 }
 return latest;
}

export function persistDraft(user, previous, next) {
 const prefix=supportDraftPrefix(user);
 if(next)localStorage.setItem(prefix+next.id,JSON.stringify(next));
 if(previous)localStorage.removeItem(prefix+previous.id);
 sessionStorage.setItem(supportCursorKey(user),next?.id||'');
}

export function acknowledgeDraft(user, sent) {
 if(!sent)return;
 localStorage.removeItem(supportDraftPrefix(user)+sent.id);
 if(sessionStorage.getItem(supportCursorKey(user))===sent.id)sessionStorage.setItem(supportCursorKey(user),'');
}
