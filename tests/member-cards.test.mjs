import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,memberDeletionSnapshot,validateImport} from '../lib/domain.mjs';
import {permissionsAt} from '../lib/permissions.mjs';

const card={name:'Анна Примерова',voice:'Альт',from:'2025-01-01',level:'main'};
const cmd=(s,type,payload,owner=true)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'helper',owner);
const add=(s,changes={})=>cmd(s,'member',{...card,...changes});
const duplicate=e=>e.status===409&&e.message==='Такой участник уже добавлен в состав';
test('Roster cards compare name, voice and membership details in the selected collective',()=>{
 const state=add(initial('Хор'));
 assert.throws(()=>add(state,{name:'  Анна Примерова  '}),duplicate);
 for(const changes of [{name:'Анна'},{voice:'Бас'},{from:'2025-02-01'},{level:'trial'}]){
  assert.equal(add(state,changes).members.length,2);
 }
 const withPause=cmd(state,'phase',{memberId:state.members[0].id,from:'2025-02-01',status:'paused',level:'main'});
 assert.equal(add(withPause).members.length,2);
 const legacy=structuredClone(state);delete legacy.members[0].history[0].reason;
 assert.throws(()=>add(legacy),duplicate);
 assert.equal(add(initial('Другой коллектив')).members.length,1);
});
test('Editing preserves the same card and refuses to turn another member into an exact copy',()=>{
 const s=add(add(initial('Хор')),{name:'Мария'});
 const change=memberId=>cmd(s,'memberEdit',{memberId,name:card.name,voice:card.voice});
 assert.deepEqual(change(s.members[0].id).members,s.members);
 assert.throws(()=>change(s.members[1].id),duplicate);
});
test('Deletion targets one ID, checks roster and attendance permissions and rejects stale confirmation',()=>{
 let s=add(add(initial('Хор')),{voice:'Бас'});
 const [first,second]=s.members;
 s=cmd(s,'event',{eventId:'event',date:'2025-02-01',time:'12:00'});
 const deletion={memberId:first.id,before:memberDeletionSnapshot(s,first)};
 s.editorPermissions={helper:{...permissionsAt('none'),members:'view'}};
 assert.throws(()=>cmd(s,'memberDelete',deletion,false),e=>e.status===403);
 s.editorPermissions.helper.members='edit';
 assert.equal(cmd(s,'memberDelete',deletion,false).members.length,1);
 s=cmd(s,'marks',{eventId:'event',changes:s.members.map(m=>({memberId:m.id,value:['present',false,null]}))});
 assert.throws(()=>cmd(s,'memberDelete',deletion,false),e=>e.status===403);
 s.editorPermissions.helper.attendance='edit';
 assert.throws(()=>cmd(s,'memberDelete',deletion,false),e=>e.status===409);
 const current={...deletion,before:memberDeletionSnapshot(s,first)};
 const renamed=cmd(s,'memberEdit',{memberId:first.id,name:'Другое имя',voice:first.voice});
 assert.throws(()=>cmd(renamed,'memberDelete',current),e=>e.status===409);
 const command={id:'confirmed',type:'memberDelete',payload:current};
 const result=applyCommand(s,command,'helper',false);
 assert.deepEqual(result.members,[second]);
 assert.deepEqual(result.marks,{event:{[second.id]:['present',false,null]}});
 assert.deepEqual(result.events,s.events);
 assert.deepEqual(applyCommand(result,command,'helper',false),result);
 assert.doesNotThrow(()=>validateImport({...structuredClone(result),format:'choir-import-v1'}));
 assert.equal(add(result).members.length,2);
});
test('Optional contacts survive legacy edits and archive round trips and can be cleared independently',()=>{
 const contacts={phone:'+44 (1632) 960-123',birthday:'2000-02-29'};
 const s=add(initial('Хор'),contacts);
 const m=s.members[0];
 assert.equal(m.phone,'+441632960123');
 assert.equal(m.birthday,contacts.birthday);
 const archive=validateImport({format:'choir-import-v1',members:structuredClone(s.members),events:[],marks:{}});
 assert.deepEqual(archive.members,s.members);
 assert.throws(()=>add(s,{...contacts,phone:'441632960123'}),duplicate);
 assert.equal(add(s,{...contacts,birthday:'2001-01-01'}).members.length,2);
 const edit=changes=>cmd(s,'memberEdit',{memberId:m.id,name:m.name,voice:m.voice,...changes});
 assert.deepEqual(edit({name:'Другое имя'}).members[0],{...m,name:'Другое имя'});
 assert.equal(edit({phone:''}).members[0].birthday,m.birthday);
 assert.equal(edit({birthday:''}).members[0].phone,m.phone);
 assert.ok(!Object.hasOwn(edit({phone:''}).members[0],'phone'));
 assert.ok(!Object.hasOwn(edit({birthday:''}).members[0],'birthday'));
 assert.throws(()=>edit({phone:'',beforeContacts:{phone:'+15550123456'}}),e=>e.status===409);
 for(const invalid of [{phone:'+'},{phone:'123*45'},{phone:'1234567890123456'},{birthday:'2001-02-29'}]){
  assert.throws(()=>edit(invalid),e=>e.status===400);
  assert.throws(()=>validateImport({...archive,format:'choir-import-v1',members:[{...m,...invalid}]}),e=>e.status===400);
 }
});
