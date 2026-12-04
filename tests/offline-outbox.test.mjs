import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,memberDeletionSnapshot} from '../lib/domain.mjs';
import {createEntry,readOutbox,storeEntry,removeEntry,restoreLegacyBase,prepareEntry,resolveEntry,projectOutbox} from '../lib/offline-outbox.mjs';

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
 const result=prepareEntry(item,doc,user);
 return result.command?{...doc,revision:doc.revision+1,state:result.next}:doc;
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
test('a competing edit, a missing record or an ambiguous delivery stops unsafe replay',()=>{
 const doc=base(),item=createEntry(doc,cmd('settings','rename',{name:'Draft'}),[],user);
 const newer={...doc,revision:doc.revision+1,state:{...doc.state,name:'Another device'}};
 assert.throws(()=>prepareEntry(item,newer,user),{status:409});
 const projection=projectOutbox(newer,[item],user);assert.equal(projection.state.name,'Another device');assert.equal(projection.blocked,true);
 const parent=createEntry(doc,add(),[],user),shown=projectOutbox(doc,[parent],user);
 const child=createEntry(shown,cmd('memberEdit','child',{name:'Changed',memberId:'local-member'}),[parent],user);
 assert.throws(()=>prepareEntry(child,{...doc,revision:child.expectedRevision},user),err=>err.conflict?.localUnavailable);
 assert.throws(()=>prepareEntry({...parent,attemptedRevision:4},{...doc,revision:1004},user),{status:409});
 assert.equal(projectOutbox(doc,[{...parent,conflict:{changes:[]}},child],user).state.members.length,0);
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
 assert.equal(prepareEntry({...old('a'),legacy:true},{...doc,revision:1500},user).command,null);
});
function conflictEntry(item,remote){
 try{prepareEntry(item,remote,user)}catch(e){assert.ok(e.conflict,e.message);return {...item,conflict:e.conflict,error:e.message};}
 assert.fail('Expected a choice of versions');
}
const remoteEdit=(doc,type,payload)=>({...doc,revision:doc.revision+1,state:applyCommand(doc.state,cmd(type,crypto.randomUUID(),payload),'helper')});

test('both choices preserve independently edited fields and recheck a newly changed field',()=>{
 const original=base(),item=createEntry(original,cmd('settings','mine',{name:'Mine',lateEnabled:true}),[],user);
 const remote=remoteEdit(original,'settings',{name:'Helpers',timezone:'Asia/Tokyo'});
 const pending=conflictEntry(item,remote);
 assert.deepEqual(pending.conflict.changes,[{field:'settings.name',local:'Mine',server:'Helpers'}]);
 for(const choice of ['local','server']){
  const resolved=resolveEntry(JSON.parse(JSON.stringify(pending)),choice),merged=commit(remote,resolved);
  assert.equal(merged.state.name,choice==='local'?'Mine':'Helpers');
  assert.equal(merged.state.timezone,'Asia/Tokyo');assert.equal(merged.state.lateEnabled,true);
  const later=remoteEdit(remote,'settings',{name:'Changed again'});
  const conflict=conflictEntry(resolved,later);
  assert.equal(conflict.conflict.changes[0].server,'Changed again');
 }
 const identical=remoteEdit(original,'settings',{name:'Mine',lateEnabled:true});
 assert.equal(prepareEntry(item,identical,user).command,null);
});

test('same roster card merges independently edited fields and contact guards',()=>{
 const original=commit(base(),createEntry(base(),add(),[],user));
 const item=createEntry(original,cmd('memberEdit','mine',{memberId:'local-member',name:'Anna',voice:'Bass',birthday:'2001-02-01',phone:'',beforeContacts:{phone:'',birthday:''}}),[],user);
 const remote=remoteEdit(original,'memberEdit',{memberId:'local-member',name:'Anna Smith',voice:'',phone:'+12345'});
 const merged=commit(remote,item).state.members[0];
 assert.deepEqual([merged.name,merged.voice,merged.phone,merged.birthday],['Anna Smith','Bass','+12345','2001-02-01']);
});

test('bulk attendance server choice retains independent local marks and a later conflict is asked again',()=>{
 let doc=base();
 for(const id of ['one','two'])doc=commit(doc,createEntry(doc,cmd('member',id,{name:id,from:'2020-04-04'}),[],user));
 doc=commit(doc,createEntry(doc,cmd('event','day',{date:'2020-05-01',time:'19:00'}),[],user));
 const present=['present',false,null],absent=['absent',false,null];
 const item=createEntry(doc,cmd('marks','mine',{eventId:'day',changes:['one','two'].map(memberId=>({memberId,before:null,value:present}))}),[],user);
 const remote=remoteEdit(doc,'marks',{eventId:'day',changes:[{memberId:'one',before:null,value:absent}]});
 const pending=conflictEntry(item,remote);
 assert.deepEqual(pending.conflict.changes,[{field:'marks.one',local:present,server:absent}]);
 assert.deepEqual(commit(remote,resolveEntry(pending,'server')).state.marks.day,{one:absent,two:present});
 assert.deepEqual(commit(remote,resolveEntry(pending,'local')).state.marks.day,{one:present,two:present});
});

test('meeting autosave merges individual pieces, added rows and a stale editor base',()=>{
 let doc=base();
 const piece=(id,title)=>({id,title,rehearsedBy:'',conductedBy:''});
 const initial={id:'m',date:'2020-01-03',kind:'service',participation:'yes',notes:'',items:[piece('a','Alpha'),piece('b','Beta')]};
 doc=remoteEdit(doc,'repertoireSave',{meeting:initial,beforeVersion:null});
 const meeting=doc.state.repertoire.meetings[0];
 const remote=remoteEdit(doc,'repertoireSave',{beforeVersion:meeting.version,meeting:{...meeting,notes:'remote note',items:[piece('a','Alpha'),piece('b','New Beta'),piece('c','Gamma')]}});
 const command=cmd('repertoireSave','mine',{beforeVersion:meeting.version,_editorBase:meeting,meeting:{...meeting,items:[piece('a','New Alpha'),piece('b','Beta'),piece('d','Delta')]}});
 const item=createEntry(remote,command,[],user);
 assert.equal(Object.hasOwn(item.command.payload,'_editorBase'),false);
 const merged=commit(remote,item).state.repertoire.meetings[0];
 assert.equal(merged.notes,'remote note');
 assert.deepEqual(merged.items.map(i=>i.title).sort(),['Delta','Gamma','New Alpha','New Beta']);
 assert.equal(merged.version,3);
});

test('overlapping catalog renames preserve concurrent per-piece changes under either choice',()=>{
 let doc=base();
 const meeting={id:'m',date:'2020-01-03',kind:'service',participation:'yes',items:[{id:'one',title:'Alpha'},{id:'two',title:'Alpha'}]};
 doc=remoteEdit(doc,'repertoireSave',{meeting,beforeVersion:null});
 const item=createEntry(doc,cmd('repertoireTitleRename','rename',{before:'Alpha',title:'Mine',beforeTitleVersion:0}),[],user);
 const remote=remoteEdit(doc,'repertoireSave',{meeting:{...meeting,items:[{id:'one',title:'Theirs'},{id:'two',title:'Alpha'},{id:'three',title:'Extra'}]},beforeVersion:1});
 const pending=conflictEntry(item,remote);
 for(const choice of ['local','server']){
  const merged=commit(remote,resolveEntry(pending,choice));
  assert.deepEqual(merged.state.repertoire.meetings[0].items.map(i=>i.title),[choice==='local'?'Mine':'Theirs','Mine','Extra']);
 }
});

test('expired receipts do not duplicate a phase even when the member has since been reactivated',()=>{
 let doc=base();
 doc=commit(doc,createEntry(doc,add(),[],user));
 const item=createEntry(doc,cmd('phase','pause',{memberId:'local-member',from:'2020-07-01',status:'paused',level:'main'}),[],user);
 let accepted=commit(doc,item);
 accepted=remoteEdit(accepted,'phase',{memberId:'local-member',from:'2020-07-01',status:'active',level:'main'});
 accepted.revision+=1000;accepted.state.applied=[];
 assert.equal(prepareEntry({...item,attemptedRevision:doc.revision},accepted,user).command,null);
 const {edit,...older}=item;
 assert.equal(prepareEntry(older,accepted,user).command,null);
});
test('a remote departure blocks only that member in a pending attendance batch',()=>{
 let doc=base();
 for(const id of ['one','two'])doc=commit(doc,createEntry(doc,cmd('member',id,{name:id,from:'2020-04-04'}),[],user));
 doc=commit(doc,createEntry(doc,cmd('event','day',{date:'2020-05-01',time:'19:00'}),[],user));
 const yes=['present',false,null],item=createEntry(doc,cmd('marks','attend',{eventId:'day',changes:['one','two'].map(memberId=>({memberId,before:null,value:yes}))}),[],user);
 const remote=remoteEdit(doc,'phase',{memberId:'one',from:'2020-05-01',level:'main',status:'left'});
 const pending=conflictEntry(item,remote);
 assert.equal(pending.conflict.localUnavailable,true);
 assert.equal(pending.conflict.changes[0].field,'marks.one.eligibility');
 const merged=commit(remote,resolveEntry(pending,'server'));
 assert.deepEqual(merged.state.marks.day,{two:yes});
});
test('a missed schedule start rolls forward only when historical rehearsals are identical',()=>{
 const doc=base(),instant=new Date();
 doc.state.timezone='UTC';
 const day=instant.toISOString().slice(0,10),yesterday=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
 const expired=(weekday)=>({choirId:doc.id,command:cmd('schedule','recurrence',{weekday,time:'20:00',from:yesterday}),edit:{before:[],local:[{from:yesterday,weekdays:[weekday],time:'20:00'}]}});
 assert.equal(prepareEntry(expired(instant.getUTCDay()),doc,user).command.payload.from,day);
 assert.throws(()=>prepareEntry(expired(new Date(yesterday).getUTCDay()),doc,user),e=>e.status===400&&!e.conflict);
});
test('a concurrent equal-version editor snapshot retains the remote changes and saves only typed fields',()=>{
 let doc=base();
 const meeting={id:'m',date:'2020-01-03',kind:'service',participation:'yes',notes:'',items:[]};
 doc=remoteEdit(doc,'repertoireSave',{meeting,beforeVersion:null});
 const localBase={...doc.state.repertoire.meetings[0],notes:'earlier local note'};
 const item=createEntry(doc,cmd('repertoireSave','mine',{_editorBase:localBase,meeting:{...localBase,label:'new label'},beforeVersion:1}),[],user);
 const saved=commit(doc,item).state.repertoire.meetings[0];
 assert.equal(saved.notes,'');assert.equal(saved.label,'new label');
});

test('same previously empty meeting accepts two independently added pieces',()=>{
 let doc=base();
 const meeting={id:'m',date:'2020-01-03',kind:'service',participation:'unknown',notes:'',items:[]};
 const mine=createEntry(doc,cmd('repertoireSave','mine',{meeting:{...meeting,notes:'mine',items:[{id:'a',title:'Alpha'}]},beforeVersion:null}),[],user);
 doc=remoteEdit(doc,'repertoireSave',{meeting:{...meeting,label:'theirs',items:[{id:'b',title:'Beta'}]},beforeVersion:null});
 const merged=commit(doc,mine).state.repertoire.meetings[0];
 assert.equal(merged.notes,'mine');assert.equal(merged.label,'theirs');
 assert.deepEqual(merged.items.map(i=>i.id).sort(),['a','b']);
});

test('a departed member never suppresses a genuine collision on another cell in the same batch',()=>{
 let doc=base();
 for(const id of ['one','two'])doc=commit(doc,createEntry(doc,cmd('member',id,{name:id,from:'2020-04-04'}),[],user));
 doc=commit(doc,createEntry(doc,cmd('event','day',{date:'2020-05-01',time:'19:00'}),[],user));
 const yes=['present',false,null],no=['absent',false,null],item=createEntry(doc,cmd('marks','attend',{eventId:'day',changes:['one','two'].map(memberId=>({memberId,before:null,value:yes}))}),[],user);
 let remote=remoteEdit(doc,'phase',{memberId:'one',from:'2020-05-01',level:'main',status:'left'});
 remote=remoteEdit(remote,'marks',{eventId:'day',changes:[{memberId:'two',before:null,value:no}]});
 const pending=conflictEntry(item,remote);
 assert.equal(pending.conflict.localUnavailable,undefined);assert.deepEqual(pending.conflict.changes.map(c=>c.field),['marks.two']);
 const unavailable=conflictEntry(resolveEntry(pending,'local'),remote);
 assert.equal(unavailable.conflict.localUnavailable,true);
 assert.deepEqual(commit(remote,resolveEntry(unavailable,'server')).state.marks.day,{two:yes});
});
test('a sequence of offline edits offers the final value once, with a durable conditional decision for each command',async()=>{
 const {foldConflict}=await import('../lib/offline-outbox.mjs');
 const original=base(),journal=[];
 for(const name of ['First draft','Second draft','Final draft']){
  const shown=projectOutbox(original,journal,user);
  journal.push(createEntry(shown,cmd('settings','set-'+journal.length,{name,lateEnabled:true}),journal,user));
 }
 const remote=remoteEdit(original,'settings',{name:'Remote',timezone:'Asia/Tokyo'});
 const initial=conflictEntry(journal[0],remote);
 const conflict=foldConflict(journal[0],initial.conflict,remote,journal,user);
 assert.deepEqual(conflict.changes,[{field:'settings.name',local:'Final draft',server:'Remote'}]);
 for(const choice of ['local','server']){
  const store=storage();for(const item of journal)storeEntry(store,user,item);
  const resolved=resolveEntry({...journal[0],conflict},choice);
  storeEntry(store,user,resolved);
  let current=remote;
  while(readOutbox(store,user).length){
   const next=readOutbox(store,user)[0];
   current=commit(current,next);
   removeEntry(store,user,next.command.id);
  }
  assert.equal(current.state.name,choice==='local'?'Final draft':'Remote');
  assert.equal(current.state.lateEnabled,true);assert.equal(current.state.timezone,'Asia/Tokyo');
  const changed=remoteEdit(remote,'settings',{name:'Newer Remote'});
  assert.equal(conflictEntry(resolved,changed).conflict.changes[0].server,'Newer Remote');
 }
});

test('returning a field to its original offline value needs no question and respects the server edit',async()=>{
 const {foldConflict}=await import('../lib/offline-outbox.mjs');
 const doc=base(),first=createEntry(doc,cmd('settings','one',{name:'Temporary'}),[],user);
 const second=createEntry(projectOutbox(doc,[first],user),cmd('settings','two',{name:doc.state.name}),[first],user);
 const remote=remoteEdit(doc,'settings',{name:'Remote'});
 const conflict=foldConflict(first,conflictEntry(first,remote).conflict,remote,[first,second],user);
 assert.equal(conflict.automatic,true);
 const s=storage();storeEntry(s,user,resolveEntry({...first,conflict},'server'));storeEntry(s,user,second);
 let result=remote;
 for(const id of ['one','two']){
  result=commit(result,readOutbox(s,user)[0]);removeEntry(s,user,id);
 }
 assert.equal(result.state.name,'Remote');assert.equal(result.revision,remote.revision);
});
