import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,memberDeletionSnapshot} from '../lib/domain.mjs';
import {createEntry,readOutbox,storeEntry,removeEntry,restoreLegacyBase,checkEntry,projectOutbox} from '../lib/offline-outbox.mjs';

const user='account';
const base=()=>({id:'group',owner:true,revision:4,state:initial('Test')});
const cmd=(type,id,payload)=>({id,type,payload});
const add=()=>cmd('member','local-member',{name:'Anna',from:'2020-04-04'});
const storage=()=>{
 const values=new Map();
 return {get length(){return values.size},key:i=>[...values.keys()][i],getItem:k=>values.get(k)??null,
  setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
};
const commit=(doc,item)=>{
 checkEntry(item,doc);
 if(doc.state.applied.includes(item.command.id))return doc;
 return {...doc,revision:doc.revision+1,state:applyCommand(doc.state,item.command,user)};
};

test('a dependent roster edit, attendance and departure replay after restart with identical entity ids',()=>{
 const original=base(),journal=[],s=storage();
 function append(command){
  const shown=projectOutbox(original,journal,user),item=createEntry(shown,command,journal,user);
  journal.push(item);storeEntry(s,user,item);
 }
 append(add());
 append(cmd('memberEdit','edit',{memberId:'local-member',name:'Anna Doe',voice:'Bass'}));
 append(cmd('event','meeting',{eventId:'stable-event',date:'2020-05-01',time:'19:00'}));
 append(cmd('marks','attend',{eventId:'stable-event',changes:[{memberId:'local-member',before:null,value:['present',false,null]}]}));
 append(cmd('phase','pause',{memberId:'local-member',from:'2020-07-01',status:'paused',level:'main'}));
 const restored=readOutbox(s,user),shown=projectOutbox(original,restored,user);
 assert.equal(shown.state.members[0].name,'Anna Doe');assert.equal(shown.state.members[0].history.length,2);
 const server=restored.reduce(commit,original);
 assert.deepEqual(memberDeletionSnapshot(shown.state,shown.state.members[0]),memberDeletionSnapshot(server.state,server.state.members[0]));
 assert.equal(server.revision,9);assert.equal(original.state.members.length,0);
 // A successful POST whose response was lost can be retried without incrementing revision.
 assert.deepEqual(commit(server,restored.at(-1)),server);
 assert.equal(projectOutbox(server,restored,user).localRevision,server.revision);
});
test('independent tabs preserve both account-scoped entries on enqueue and acknowledgement',()=>{
 const s=storage(),doc=base(),first=createEntry(doc,add(),[],user);
 const second=createEntry(doc,cmd('member','other-member',{name:'Alex',from:'2020-05-01'}),[],user);
 storeEntry(s,user,first);storeEntry(s,user,second);storeEntry(s,'account2',first);
 removeEntry(s,user,first.command.id);
 assert.deepEqual(readOutbox(s,user).map(q=>q.command.id),['other-member']);assert.equal(readOutbox(s,'account2').length,1);
});
test('a newer server revision, a removed prerequisite or an expired receipt stops unsafe delivery',()=>{
 const doc=base(),item=createEntry(doc,cmd('settings','rename',{name:'Draft'}),[],user);
 const newer={...doc,revision:doc.revision+1,state:{...doc.state,name:'Another device'}};
 assert.throws(()=>checkEntry(item,newer),{status:409});
 const projection=projectOutbox(newer,[item],user);assert.equal(projection.state.name,'Another device');assert.equal(projection.blocked,true);
 const parent=createEntry(doc,add(),[],user),shown=projectOutbox(doc,[parent],user);
 const child=createEntry(shown,cmd('memberEdit','child',{name:'Changed',memberId:'local-member'}),[parent],user);
 assert.throws(()=>checkEntry(child,{...doc,revision:child.expectedRevision}),{status:409});
 assert.throws(()=>checkEntry(parent,{...doc,revision:parent.expectedRevision+1000}),{status:409});
 assert.equal(projectOutbox(doc,[{...parent,error:'Conflict'},child],user).state.members.length,0);
});
test('old overlaid marks and their pending queue can be reopened or discarded offline',()=>{
 let doc=base();doc=commit(doc,createEntry(doc,add(),[],user));
 doc=commit(doc,createEntry(doc,cmd('event','event',{eventId:'day',date:'2020-05-01',time:'19:00'}),[],user));
 const command=cmd('marks','attendance',{eventId:'day',changes:[{memberId:'local-member',before:null,value:['present',false,null]}]});
 const old={...doc,state:applyCommand(doc.state,command,user)},s=storage();
 s.setItem('choir:queue:'+user,JSON.stringify([{choirId:doc.id,command}]));
 const journal=readOutbox(s,user),server=restoreLegacyBase(old,journal);
 assert.equal(s.getItem('choir:queue:'+user),null);assert.equal(readOutbox(s,user).length,1);
 assert.equal(server.state.applied.includes('attendance'),false);
 assert.deepEqual(projectOutbox(server,journal,user).state.marks.day['local-member'],['present',false,null]);
 assert.equal(projectOutbox(server,[],user).state.marks.day['local-member'],undefined);
});
test('a quota error does not acknowledge the edit or change the server snapshot',()=>{
 const doc=base(),item=createEntry(doc,add(),[],user);
 assert.throws(()=>storeEntry({setItem(){throw Error('quota')}},user,item),/quota/);
 assert.equal(doc.state.members.length,0);
});
test('full storage retains legacy entries and supports individual acknowledgements without a migration copy',()=>{
 const s=storage(),key='choir:queue:'+user;
 const old=id=>({choirId:'g',command:{id,type:'marks',payload:{changes:[]}}});
 s.setItem(key,JSON.stringify([old('a'),old('b')]));
 const save=s.setItem;
 s.setItem=(k,v)=>{if(k!==key)throw Error('quota');save(k,v)};
 assert.deepEqual(readOutbox(s,user).map(e=>e.command.id),['a','b']);
 removeEntry(s,user,'a');assert.deepEqual(readOutbox(s,user).map(e=>e.command.id),['b']);
 removeEntry(s,user,'b');assert.equal(readOutbox(s,user).length,0);
 const doc=base();doc.state.applied=Array.from({length:1000},(_,i)=>'receipt-'+i);
 assert.throws(()=>checkEntry({...old('a'),legacy:true},doc),{status:409});
});
