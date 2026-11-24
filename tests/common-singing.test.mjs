import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {initial,applyCommand,validateImport} from '../lib/domain.mjs';
import {singingSong,singingReport,singingSummary,singingServices,searchSinging} from '../lib/common-singing.mjs';
import {handleApi} from '../lib/api.ts';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
const cmd=(type,payload)=>({id:crypto.randomUUID(),type,payload});
const apply=(s,type,p)=>applyCommand(s,cmd(type,p),'owner');
const item=(value,id='one',extra={})=>({id,value,regent:'',pianist:'',...extra});
const save=(s,date,items,beforeVersion=null)=>apply(s,'singingSave',{day:{date,items},beforeVersion});
const people=(s,role,name)=>apply(s,'singingPersonAdd',{role,name,beforeVersion:s.singing?.settingsVersion||0});
test('number lookup is transient, normalized numbers and free text persist separately without touching other repertoire',()=>{
 let s=initial('Хор');s=people(s,'regents','Анна');s=people(s,'pianists','Пётр');const before=structuredClone(s);
 s=save(s,'2026-11-22',[item('001','a',{title:'DO NOT SAVE',regent:'Анна',pianist:'Пётр'}),item('Новая песня','b')]);
 assert.deepEqual(s.singing.days[0].items,[item('1','a',{regent:'Анна',pianist:'Пётр'}),item('Новая песня','b')]);
 assert.equal(JSON.stringify(s).includes(singingSong('1').title),false);assert.deepEqual(s.events,before.events);assert.equal(s.repertoire,undefined);assert.deepEqual(s.marks,before.marks);assert.equal(before.singing.days.length,0);
});
test('day versions prevent stale creates/edits, clearing keeps a tombstone, and idempotency works',()=>{
 const c=cmd('singingSave',{day:{date:'2026-11-22',items:[item('1')]},beforeVersion:null});
 const s=applyCommand(initial('Хор'),c,'owner');assert.deepEqual(applyCommand(s,c,'owner'),s);
 assert.throws(()=>save(s,'2026-11-22',[item('2')]),e=>e.status===409);
 const cleared=save(s,'2026-11-22',[],1);assert.equal(cleared.singing.days[0].version,2);assert.equal(singingReport(cleared.singing,'2026-11-22').length,0);
 assert.throws(()=>save(cleared,'2026-11-22',[item('1')],1),e=>e.status===409);
 assert.equal(save(cleared,'2026-11-23',[item('2')]).singing.days.length,2);
});
test('settings reject duplicates/stale lists and preserve historical assignments while blocking new use of removed names',()=>{
 let s=people(initial('Хор'),'regents','Ёлка');assert.throws(()=>people(s,'regents','елка'));
 s=save(s,'2026-11-22',[item('1','a',{regent:'Ёлка'})]);
 s=apply(s,'singingPersonRemove',{role:'regents',name:'Ёлка',beforeVersion:1});assert.deepEqual(s.singing.regents,[]);assert.equal(s.singing.days[0].items[0].regent,'Ёлка');
 assert.throws(()=>apply(s,'singingPersonAdd',{role:'regents',name:'Новое',beforeVersion:1}),e=>e.status===409);
 assert.throws(()=>save(s,'2026-11-23',[item('2','b',{regent:'Ёлка'})]),e=>e.status===409);
 s=save(s,'2026-11-22',[item('2','a',{regent:'Ёлка'})],1);assert.equal(s.singing.days[0].items[0].regent,'Ёлка');
});
test('validation rejects invalid dates, unknown numbers, unsafe or duplicate ids, limits, and unknown assignments atomically',()=>{
 const original=initial('Хор');
 for(const [day,items]of [['2026-02-30',[item('1')]],['2026-01-01',[item('0')]],['2026-01-01',[item('999999')]],['2026-01-01',[item('')]],['2026-01-01',[item('1','__proto__')]],['2026-01-01',[item('1'),item('2')]],['2026-01-01',[item('1','a',{regent:'Unknown'})]],['2026-01-01',Array.from({length:101},(_,i)=>item('1',String(i)))]])assert.throws(()=>save(original,day,items));
 assert.equal(original.singing,undefined);
});
test('statistics derive only from calendar, deduplicate per service, include every saved date, support title/number prefix and recency across years',()=>{
 let s=initial('Хор');s=save(s,'2025-12-31',[item('1')]);s=save(s,'2026-01-01',[item('1'),item('001','b'),item('  Ёлка  ', 'c')]);s=save(s,'2026-11-22',[item('елка')]);s=save(s,'2026-12-01',[item('2'),item('1','b')]);
 const r=singingReport(s.singing,'2026-11-22'),one=r.find(s=>s.value==='1'),two=r.find(s=>s.value==='2'),custom=r.find(s=>!s.number);
 assert.equal(r.length,3);assert.equal(one.count,3);assert.equal(one.yearCount,2);assert.equal(one.last,'2026-12-01');assert.equal(one.daysAgo,-9);assert.equal(two.count,1);assert.equal(two.last,'2026-12-01');assert.equal(custom.count,2);assert.equal(custom.daysAgo,0);
 assert.equal(searchSinging(r,'слушайте пов').length,1);assert.equal(searchSinging(r,'№ 1')[0].key,one.key);assert.equal(searchSinging(r,'ёл')[0].key,custom.key);
 s=save(s,'2026-12-01',[],1);assert.equal(singingReport(s.singing,'2026-11-22').length,2);
});
test('archive roundtrip includes singing and blocks overwrite of a nonempty singing calendar/settings',()=>{
 let s=people(initial('Хор'),'pianists','Пётр');s=save(s,'2026-11-22',[item('1','a',{pianist:'Пётр'})]);
 const archive={format:'choir-import-v1',members:[],events:[],marks:{},singing:s.singing};const validated=validateImport(structuredClone(archive));assert.deepEqual(validated.singing.days,s.singing.days);
 const imported=apply(initial('Другой'),'import',{data:archive});assert.deepEqual(imported.singing.days,s.singing.days);assert.deepEqual(imported.singing.pianists,['Пётр']);assert.throws(()=>apply(s,'import',{data:archive}));
 const bad=structuredClone(archive);bad.singing.days.push(bad.singing.days[0]);assert.throws(()=>validateImport(bad));
});
test('API authorizes choir participants, preserves account dictionaries and other choirs, rejects stale writes and unauthorized users',async()=>{
 const db=new DatabaseSync(':memory:');try{
  for(const file of ['0000_graceful_wasp.sql','0001_song_dictionaries.sql','0002_singing_dictionaries.sql'])db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
  const s=initial('Хор');s.editors=['helper'];for(const id of ['a','b'])db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run(id,'owner',JSON.stringify(s),'2026-11-22');
  const adapter=sqliteAdapter(db),call=async(user,command)=>handleApi(new Request('https://choir.test/api/choirs/a/command',{method:'POST',body:JSON.stringify(command)}),adapter,async()=>user?{userId:user}:null);
  const c={...cmd('singingSave',{day:{date:'2026-11-22',items:[item('1')]},beforeVersion:null}),revision:0};
  assert.equal((await call(null,c)).status,401);assert.equal((await call('outsider',c)).status,403);assert.equal((await call('helper',c)).status,200);assert.equal((await call('helper',c)).status,200);
  const row=db.prepare("SELECT * FROM choirs WHERE id='a'").get();assert.equal(row.revision,1);assert.equal(JSON.stringify(row).includes(singingSong('1').title),false);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM song_dictionaries').get().n,0);assert.equal(db.prepare("SELECT revision FROM choirs WHERE id='b'").get().revision,0);
  assert.equal((await call('owner',{...c,id:crypto.randomUUID(),revision:1})).status,409);
  const deletion={...cmd('singingDelete',{serviceId:'2026-11-22',beforeVersion:1}),revision:1};
  assert.equal((await call('outsider',deletion)).status,403);assert.equal((await call('helper',deletion)).status,200);assert.equal((await call('helper',deletion)).status,200);
  const deleted=JSON.parse(db.prepare("SELECT state FROM choirs WHERE id='a'").get().state);assert.equal(singingServices(deleted.singing).length,0);assert.equal(singingReport(deleted.singing,'2026-11-22').length,0);
  assert.equal((await call('owner',{...c,id:crypto.randomUUID(),revision:2})).status,409);
  assert.equal(db.prepare("SELECT revision FROM choirs WHERE id='b'").get().revision,0);
assert.equal(db.prepare("SELECT revision FROM choirs WHERE id='a'").get().revision,2);assert.deepEqual(JSON.parse(db.prepare("SELECT state FROM choirs WHERE id='a'").get().state),deleted);
 }finally{db.close()}
});

test('two services on the same date retain independent assignments, songs and versions',()=>{
 let s=initial('Хор');for(const [role,name] of [['regents','Анна'],['regents','Иван'],['pianists','Пётр'],['pianists','Мария']])s=people(s,role,name);
 const morning={id:'morning',date:'2026-11-22',regent:'Анна',pianist:'Пётр',items:[item('1')]};
 const evening={id:'evening',date:'2026-11-22',regent:'Иван',pianist:'Мария',items:[item('1'),item('2','b')]};
 s=apply(s,'singingSave',{day:morning,beforeVersion:null});s=apply(s,'singingSave',{day:evening,beforeVersion:null});
 assert.equal(s.singing.days.length,2);assert.equal(s.singing.days[0].regent,'Анна');assert.equal(s.singing.days[1].pianist,'Мария');
 const before=structuredClone(s.singing.days[1]);s=apply(s,'singingSave',{day:{...morning,regent:'Иван'},beforeVersion:1});assert.deepEqual(s.singing.days[1],before);
 assert.throws(()=>apply(s,'singingSave',{day:morning,beforeVersion:1}),e=>e.status===409);
 assert.throws(()=>apply(s,'singingSave',{day:{...morning,date:'2026-11-23'},beforeVersion:2}),e=>e.status===409);
 assert.throws(()=>save(s,'2026-11-22',[item('3')]),e=>e.status===409);
 const report=singingReport(s.singing,'2026-11-22'),one=report.find(s=>s.value==='1');assert.equal(one.count,2);assert.equal(one.yearCount,2);assert.deepEqual(one.services.map(s=>[s.id,s.number]),[['morning',1],['evening',2]]);
 const imported=validateImport({format:'choir-import-v1',members:[],events:[],marks:{},singing:s.singing});assert.equal(imported.singing.days.length,2);assert.equal(imported.singing.days[1].pianist,'Мария');
});

test('legacy dates upgrade on edit without losing historical row credits; removed names remain valid only for their service',async()=>{
 const {singingServices}=await import('../lib/common-singing.mjs');
 let s=people(initial('Хор'),'regents','Анна');s=save(s,'2026-11-22',[item('1','a',{regent:'Анна'})]);
 s=apply(s,'singingPersonRemove',{role:'regents',name:'Анна',beforeVersion:1});
 const before=structuredClone(s),service=singingServices(s.singing)[0];assert.deepEqual(s,before);assert.equal(service.id,'2026-11-22');assert.equal(service.regent,'Анна');
 s=apply(s,'singingSave',{day:{...service,items:[{...service.items[0],value:'2'}]},beforeVersion:1});assert.equal(s.singing.days.length,1);assert.equal(s.singing.days[0].regent,'Анна');assert.equal(s.singing.days[0].items[0].regent,'Анна');
 assert.throws(()=>apply(s,'singingSave',{day:{id:'new',date:service.date,regent:'Анна',pianist:'',items:[item('2')]},beforeVersion:null}),e=>e.status===409);
 assert.throws(()=>save(s,service.date,[item('2')],2),e=>e.status===409);
 s=apply(s,'singingSave',{day:{...s.singing.days[0],regent:''},beforeVersion:2});assert.equal(s.singing.days[0].regent,'');
});

test('service IDs and header assignments validate atomically, including duplicate archive IDs',()=>{
 const original=initial('Хор'),service={id:'a',date:'2026-11-22',regent:'',pianist:'',items:[]};
 for(const change of [{id:'__proto__'},{id:''},{regent:'Unknown'},{pianist:'Unknown'}])assert.throws(()=>apply(original,'singingSave',{day:{...service,...change},beforeVersion:null}));
 assert.equal(original.singing,undefined);
 const s=apply(original,'singingSave',{day:service,beforeVersion:null});assert.equal(s.singing.days[0].version,1);
 const archive={format:'choir-import-v1',members:[],events:[],marks:{},singing:{...s.singing,days:[service,{...service,date:'2026-11-23'}]}};assert.throws(()=>validateImport(archive));
});

test('deletion removes only the selected service, survives archive roundtrip and blocks stale resurrection',()=>{
 let s=initial('Хор');
 for(const id of ['a','b'])s=apply(s,'singingSave',{day:{id,date:'2027-01-01',items:[item('1')]},beforeVersion:null});
 const before=structuredClone(s.singing.days[1]);
 assert.throws(()=>apply(s,'singingDelete',{serviceId:'a',beforeVersion:0}),e=>e.status===409);
 const deletion=cmd('singingDelete',{serviceId:'a',beforeVersion:1});s=applyCommand(s,deletion,'owner');
 assert.deepEqual(applyCommand(s,deletion,'owner'),s);assert.equal(s.singing.days[0].version,2);assert.equal(s.singing.days[0].deleted,true);assert.deepEqual(s.singing.days[0].items,[]);assert.deepEqual(s.singing.days[1],before);
 assert.deepEqual(singingServices(s.singing).map(d=>d.id),['b']);assert.equal(singingReport(s.singing,'2026-11-22')[0].count,1);
 assert.deepEqual(singingReport(s.singing,'2026-11-22')[0].services,[{id:'b',date:'2027-01-01',number:1}]);
 for(const beforeVersion of [null,1,2])assert.throws(()=>apply(s,'singingSave',{day:{id:'a',date:'2027-01-01',items:[item('2')]},beforeVersion}),e=>e.status===409);
 assert.throws(()=>apply(s,'singingDelete',{serviceId:'a',beforeVersion:2}),e=>e.status===409);
 const restored=apply(initial('Восстановленный'),'import',{data:{format:'choir-import-v1',members:[],events:[],marks:{},singing:s.singing}});
 assert.equal(singingServices(restored.singing).length,1);assert.equal(singingReport(restored.singing,'2026-11-22')[0].count,1);
 s=apply(s,'singingSave',{day:{id:'c',date:'2027-01-01',items:[item('2')]},beforeVersion:null});assert.equal(singingServices(s.singing).length,2);
 let old=save(initial('Архив'),'2026-01-01',[item('1')]);old=apply(old,'singingDelete',{serviceId:'2026-01-01',beforeVersion:1});assert.equal(singingReport(old.singing,'2026-11-22').length,0);
 assert.throws(()=>save(old,'2026-01-01',[item('2')]),e=>e.status===409);
});
test('period summaries deduplicate songs, include future dates and count historical people accurately',()=>{
 const singing={days:[
  {id:'a',date:'2026-12-01',regent:'Анна',pianist:'Пётр',items:[item('1'),item('001','b'),item('Текст','c')]},
  {id:'b',date:'2026-12-01',regent:'Анна',pianist:'',items:[item('1')]},
  {date:'2025-01-01',items:[item('1','a',{regent:'Иван'}),item('2','b',{regent:'Анна'})]},
  {id:'empty',date:'2026-12-02',regent:'Анна',items:[]},
  {id:'deleted',date:'2026-12-03',deleted:true,items:[item('3')]}
 ]};
 const all=singingSummary(singing,'2026-11-22');assert.equal(all.songs,3);assert.equal(all.performances,5);assert.equal(all.services,3);assert.equal(all.average,5/3);
 assert.deepEqual(all.regents,[{name:'Анна',services:3,performances:4},{name:'Иван',services:1,performances:1}]);assert.deepEqual(all.pianists,[{name:'Пётр',services:1,performances:2}]);
 const range={from:'2026-01-01',to:'2026-12-31'},year=singingSummary(singing,'2026-11-22',range);assert.equal(year.songs,2);assert.equal(year.performances,3);assert.equal(year.services,2);assert.equal(year.average,1.5);assert.deepEqual(year.months,[{month:'2026-12',services:2,performances:3}]);
 assert.equal(singingReport(singing,'2026-11-22',range).find(s=>s.value==='1').count,2);
 assert.equal(singingSummary(singing,'2026-11-22',{from:'2028-01-01'}).average,0);
});
