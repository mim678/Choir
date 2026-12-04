import {ownedCollectives} from './assistant-collectives.mjs';
import {hasAccess} from './permissions.mjs';

// JSON Merge Patch removes only the deleted collective's grants. A one-use
// invitation without any remaining active grants is revoked altogether.
function grantPatch(grants,paused,id){
 const activeTarget=Object.hasOwn(grants||{},id),pausedTarget=Object.hasOwn(paused||{},id);
 if(!activeTarget&&!pausedTarget)return;
 if(grants&&!Object.entries(grants).some(([key,access])=>key!==id&&hasAccess(access)))return null;
 const remove={[id]:null};
 return {...(activeTarget?{collectives:remove}:{}),...(pausedTarget?{pausedGrants:remove}:{})};
}

function invitationPatch(row,id){
 const patch={},current=grantPatch(row.inviteCollectives,row.invitePausedGrants,id);
 if(current===null){
  Object.assign(patch,{invite:null,inviteLabel:null,invitePermissions:null,inviteCollectives:null,invitePausedGrants:null});
 }else if(current){
  if(current.collectives)patch.inviteCollectives=current.collectives;
  if(current.pausedGrants)patch.invitePausedGrants=current.pausedGrants;
 }
 for(const [token,entry] of Object.entries(row.pendingInvites||{})){
  const pending=grantPatch(entry.collectives,entry.pausedGrants,id);
  if(pending!==undefined)(patch.pendingInvites??={})[token]=pending;
 }
 return patch;
}

export async function deleteCollective(db,id,owner,revision){
 const rows=await ownedCollectives(db,owner);
 const versions=rows.map(({id,revision})=>({id,revision}));
 // Check the whole invitation directory at the instant of deletion. Concurrent
 // edits must not reintroduce a dangling grant or revoke a replacement link.
 const remove=db.prepare(`DELETE FROM choirs WHERE id=? AND owner=? AND revision=?
  AND NOT EXISTS (SELECT 1 FROM choirs c WHERE c.owner=? AND NOT EXISTS (
   SELECT 1 FROM json_each(?) v WHERE v.value->>'$.id'=c.id AND v.value->>'$.revision'=c.revision))`)
  .bind(id,owner,revision,owner,JSON.stringify(versions));
 const writes=[remove];
 for(const row of rows){
  if(row.id===id)continue;
  const patch=invitationPatch(row,id);
  if(Object.keys(patch).length)writes.push(db.prepare(`UPDATE choirs SET state=json_patch(state,?),revision=revision+1
   WHERE id=? AND owner=? AND revision=? AND NOT EXISTS (SELECT 1 FROM choirs WHERE id=?)`)
   .bind(JSON.stringify(patch),row.id,owner,row.revision,id));
 }
 const [result]=await db.batch(writes);
 return result.meta.changes===1;
}
