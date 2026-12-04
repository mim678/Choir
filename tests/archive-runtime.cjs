const {request}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18734';
(async()=>{
 const {sample}=await import('./archive-fixture.mjs'),{permissionsAt}=await import('../lib/permissions.mjs');
 const contexts=[];
 async function account(prefix){const c=await request.newContext();contexts.push(c);const r=await c.post(base+'/auth/login',{headers:{Origin:process.env.API_ORIGIN||'http://localhost:18610'},form:{email:prefix+Date.now()+'@example.test',password:'Disposable-test-1734',action:'register'},maxRedirects:0});assert.equal(r.status(),303);return c}
 const owner=await account('owner'),helper=await account('helper'),other=await account('other');
 const call=async(c,path,body)=>{const r=await c.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:process.env.API_ORIGIN||'http://localhost:18610'},...(body?{data:body}:{})});return {status:r.status(),data:await r.json()}};
 const c=await call(owner,'choirs',{collectiveType:'choir',name:'Проверка архива 1734'});assert.equal(c.status,201);const id=c.data.id,path='choirs/'+id;
 const cmd=async(ctx,type,payload)=>{const d=await call(owner,path),command={id:crypto.randomUUID(),revision:d.data.revision,type,payload};return {...await call(ctx,path+'/command',command),command}};
 const fixture=sample(8,12);assert.equal((await cmd(owner,'import',{data:{format:'choir-import-v1',members:fixture.members,events:fixture.events,marks:fixture.marks,repertoire:fixture.repertoire,singing:fixture.singing}})).status,200);
 const rights={...permissionsAt('none'),attendance:'view',repertoire:'edit',singing:'edit'};
 assert.equal((await cmd(owner,'invite',{enabled:true,permissions:rights,label:'Помощник'})).status,200);const token=(await call(owner,path)).data.state.invite;
 assert.equal((await call(helper,'join',{token})).status,200);assert.equal((await call(other,'join',{token})).status,404);
 const doc=(await call(helper,path)).data;assert.deepEqual(doc.access,rights);assert.equal(doc.state.share.token,undefined);assert.equal(doc.state.members[0].history[0].reason,undefined);
 assert.equal((await cmd(helper,'marks',{})).status,403);assert.equal((await call(helper,path+'/stats')).status,403);
 const m=doc.state.repertoire.meetings[0];m.items[0].title='Проверено через настоящий API';const saved=await cmd(helper,'repertoireSave',{meeting:m,beforeVersion:m.version});assert.equal(saved.status,200);
 const exported=await call(helper,path+'/export?from=2026-01-01&to=2026-12-31');assert.equal(exported.status,200);assert.equal(exported.data.repertoire.meetings[0].items[0].title,m.items[0].title);assert.equal(exported.data.statistics,undefined);assert.equal(exported.data.audit,undefined);
 const beforeDelete=(await call(owner,path)).data.state;assert.equal((await cmd(helper,'repertoireDelete',{meetingId:m.id,beforeVersion:m.version+1})).status,200);const afterDelete=(await call(owner,path)).data.state;assert.deepEqual(afterDelete.events,beforeDelete.events);assert.deepEqual(afterDelete.marks,beforeDelete.marks);
 const helperId=(await call(helper,'me')).data.id;assert.equal((await cmd(owner,'editorAccess',{userId:helperId,permissions:permissionsAt('view'),label:'Изменён'})).status,200);assert.equal((await call(helper,path+'/command',saved.command)).status,403,'replay after downgrade');
 assert.equal((await call(helper,path+'/stats?from=2026-01-01&to=2026-12-31')).status,200);
 assert.equal((await cmd(owner,'revokeEditor',{userId:helperId})).status,200);assert.equal((await call(helper,path+'/export')).status,403);
 const final=(await call(owner,path)).data.state;assert.deepEqual(final.marks,fixture.marks);
 const all=await call(owner,path+'/export?from=2026-01-01&to=2026-12-31');assert.equal(all.data.scope,'all');assert.equal(all.data.members.length,8);assert.equal(all.data.statistics.present>0,true);assert.equal(JSON.stringify(all.data).includes(final.share.token),false);
 const result={signup:true,invite:true,mixedRights:true,deniedReplay:true,revocation:true,export:true,marksPreserved:true};fs.writeFileSync('outputs/archive-1734/runtime-e2e.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));for(const c of contexts)await c.dispose();
})().catch(e=>{console.error(e);process.exit(1)});
