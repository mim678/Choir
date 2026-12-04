// Older installations kept their latest one-use link in these four fields.
import {permissionsAt} from './permissions.mjs';

export function currentInvitation(state){
 return {label:state.inviteLabel||'',permissions:state.invitePermissions||permissionsAt('view'),collectives:state.inviteCollectives,pausedGrants:state.invitePausedGrants};
}

export function invitationFor(state,token,sourceId){
 const entry=token===state.invite&&token?currentInvitation(state):Object.hasOwn(state.pendingInvites||{},token)?state.pendingInvites[token]:null;
 return entry?{token,sourceId,label:entry.label,grants:entry.collectives||{[sourceId]:entry.permissions},...(entry.pausedGrants&&Object.keys(entry.pausedGrants).length?{pausedGrants:entry.pausedGrants}:{})}:null;
}

export function invitationsFor(state,sourceId){
 const tokens=Object.keys(state.pendingInvites||{}).reverse();
 if(state.invite)tokens.unshift(state.invite);
 return tokens.map(token=>invitationFor(state,token,sourceId));
}
