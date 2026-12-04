// Only permission metadata crosses collective boundaries in the owner's settings.
import {invitationFor,invitationsFor} from './invitations.mjs';
import {DomainError} from './domain.mjs';
import {SECTIONS,accessFor,hasAccess,permissionsAt,validPermissions} from './permissions.mjs';

export async function ownedCollectives(db,owner){
 const {results}=await db.prepare(`SELECT id,revision,state->>'$.name' AS name,state->'$.editors' AS editors,
  state->'$.editorPermissions' AS permissions,state->'$.editorLabels' AS labels,state->'$.editorPausedPermissions' AS paused,
  state->>'$.invite' AS invite,state->>'$.inviteLabel' AS inviteLabel,state->'$.invitePermissions' AS invitePermissions,
  state->'$.inviteCollectives' AS inviteCollectives,state->'$.pendingInvites' AS pendingInvites,state->'$.invitePausedGrants' AS invitePausedGrants
  FROM choirs WHERE owner=? ORDER BY created_at,id`).bind(owner).all();
 return results.map(row=>({id:row.id,name:row.name,revision:row.revision,editors:JSON.parse(row.editors)||[],
  editorPausedPermissions:JSON.parse(row.paused)||{},invitePausedGrants:JSON.parse(row.invitePausedGrants),
  invite:row.invite,inviteLabel:row.inviteLabel,invitePermissions:JSON.parse(row.invitePermissions),
  inviteCollectives:JSON.parse(row.inviteCollectives),pendingInvites:JSON.parse(row.pendingInvites),
  editorPermissions:JSON.parse(row.permissions)||{},editorLabels:JSON.parse(row.labels)||{}}));
}

export function assistantDirectory(rows,currentId){
 const helpers=new Map();
 for(const row of rows)for(const id of row.editors){
  if(!helpers.has(id))helpers.set(id,{id,grants:{},labels:{}});
  const helper=helpers.get(id);
  helper.grants[row.id]=accessFor(row,id);
  helper.labels[row.id]=row.editorLabels[id]||'';
  if(row.editorPausedPermissions?.[id]){
   helper.pausedGrants??={};helper.pausedGrants[row.id]=row.editorPausedPermissions[id];
  }
 }
 const invites=rows.flatMap(row=>invitationsFor(row,row.id));
 const current=rows.find(row=>row.id===currentId);
 return {invites,invite:current?.invite?invitationFor(current,current.invite,currentId):null,collectives:rows.map(({id,name})=>({id,name})),helpers:[...helpers.values()]};
}

export function checkGrants(grants,rows){
 if(!grants||typeof grants!=='object'||Array.isArray(grants)||
  !Object.entries(grants).every(([id,access])=>rows.some(row=>row.id===id)&&validPermissions(access)))
  throw new DomainError('Проверьте коллективы и права разделов');
}

export function checkPausedGrants(pausedGrants,grants,rows){
 if(pausedGrants===undefined)return;
 checkGrants(pausedGrants,rows);
 if(Object.entries(pausedGrants).some(([id,access])=>hasAccess(grants?.[id])||!hasAccess(access)))
  throw new DomainError('Проверьте коллективы и права разделов');
}

function grant(row,userId,access,label,paused){
 if(paused)row.editorPausedPermissions[userId]=paused;
 else delete row.editorPausedPermissions[userId];
 if(!row.editors.includes(userId))row.editors.push(userId);
 row.editorPermissions[userId]=access;
 row.editorLabels[userId]=label;
}

const conflict=()=>new DomainError('Права изменились. Обновите настройки и повторите.',409);
async function commitAccess(db,owner,rows,actor,type,checkRows=rows){
 if(!rows.length)return;
 // Materialize the revision check before updating any row. One SQLite statement
 // commits the entire selection (including consuming an invitation) or none of it.
 const changes=rows.map(({id,revision,editors,editorPermissions,editorLabels,editorPausedPermissions,consume})=>({id,revision,editors,editorPermissions,editorLabels,editorPausedPermissions,consume}));
 const result=await db.prepare(`WITH edits AS MATERIALIZED (
   SELECT value AS data,value->>'$.id' AS id,value->>'$.revision' AS revision FROM json_each(?)
  ), checked AS MATERIALIZED (
   SELECT NOT EXISTS (SELECT 1 FROM json_each(?) r LEFT JOIN choirs c ON c.id=r.value->>'$.id'
    AND c.revision=r.value->>'$.revision' AND c.owner=? WHERE c.id IS NULL) AS valid
  )
  UPDATE choirs SET revision=choirs.revision+1,
   state=json_set(CASE
    WHEN edits.data->>'$.consume' IS NULL THEN state
    WHEN state->>'$.invite'=edits.data->>'$.consume' THEN json_set(state,'$.invite',NULL)
    ELSE json_remove(state,'$.pendingInvites."' || (edits.data->>'$.consume') || '"') END,
    '$.editors',json(edits.data->'$.editors'),
    '$.editorPermissions',json(edits.data->'$.editorPermissions'),'$.editorLabels',json(edits.data->'$.editorLabels'),
    '$.editorPausedPermissions',json(edits.data->'$.editorPausedPermissions'),
    '$.audit',json_insert(CASE WHEN json_array_length(state,'$.audit')>=500 THEN json_remove(state->'$.audit','$[0]')
     ELSE coalesce(state->'$.audit','[]') END,'$[#]',json(?)))
   FROM edits WHERE choirs.id=edits.id AND (SELECT valid FROM checked)`)
  .bind(JSON.stringify(changes),JSON.stringify(checkRows.map(({id,revision})=>({id,revision}))),owner,JSON.stringify({at:new Date().toISOString(),actor,type})).run();
 if(result.meta.changes!==rows.length)throw conflict();
}

export async function saveAssistant(db,owner,rows,p,currentId){
 const helper=assistantDirectory(rows).helpers.find(h=>h.id===p?.userId);
 if(!helper||helper.id===owner)throw new DomainError('Помощник не найден',404);
 if(JSON.stringify(helper)!==JSON.stringify(p.before))throw conflict();
 checkGrants(p.grants,rows);
 checkPausedGrants(p.pausedGrants,p.grants,rows);
 if(typeof p.label!=='string'||p.label.length>120||typeof p.remove!=='boolean')throw new DomainError('Проверьте параметры помощника');
 const changed=[],label=p.label.trim(),oldLabel=Object.values(helper.labels).find(Boolean)||'';
 for(const row of rows){
  const existing=row.editors.includes(helper.id);
  if(p.remove){
   if(!existing)continue;
   row.editors=row.editors.filter(id=>id!==helper.id);
   delete row.editorPermissions[helper.id];delete row.editorLabels[helper.id];delete row.editorPausedPermissions[helper.id];
  }else{
   const access=p.grants[row.id]||permissionsAt('none');
   const oldPaused=helper.pausedGrants?.[row.id];
   const paused=hasAccess(access)?undefined:(p.pausedGrants===undefined?oldPaused:p.pausedGrants[row.id]);
   if(!existing&&!hasAccess(access)&&!paused)continue;
   const nextLabel=existing&&label===oldLabel?helper.labels[row.id]:label;
   if(existing&&SECTIONS.every(([key])=>helper.grants[row.id][key]===access[key])&&helper.labels[row.id]===nextLabel&&JSON.stringify(paused)===JSON.stringify(oldPaused))continue;
   grant(row,helper.id,access,nextLabel,paused);
  }
  changed.push(row);
 }
 await commitAccess(db,owner,changed,owner,p.remove?'revokeEditor':'editorAccess',rows);
 return assistantDirectory(rows,currentId);
}

export async function acceptInvitation(db,row,token,userId){
 if(row.owner===userId)return {id:row.id};
 const rows=await ownedCollectives(db,row.owner);
 const source=rows.find(r=>r.id===row.id);
 if(source?.revision!==row.revision)throw conflict();
 const {grants,label,pausedGrants}=invitationFor(source,token,row.id);
 checkGrants(grants,rows);
 const changed=[],visible=[];
 for(const target of rows){
  const access=grants[target.id]||permissionsAt('none'),paused=pausedGrants?.[target.id];
  if(!hasAccess(access)&&!paused)continue;
  if(target.editors.includes(userId)){
   if(hasAccess(access)&&hasAccess(accessFor(target,userId)))visible.push(target.id);
   continue;
  }
  grant(target,userId,access,label,paused);
  changed.push(target);if(hasAccess(access))visible.push(target.id);
 }
 if(!visible.length)throw new DomainError('Нет доступа к коллективу',403);
 if(changed.length){
  source.consume=token;
  if(!changed.includes(source))changed.push(source);
  await commitAccess(db,row.owner,changed,userId,'join');
 }
 return {id:visible.includes(row.id)?row.id:visible[0]};
}
