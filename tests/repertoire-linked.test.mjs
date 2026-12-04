import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,calendar,statistics,validateImport} from '../lib/domain.mjs';
import {calendarMeetings} from '../lib/meeting-links.mjs';
import {repertoirePeriod} from '../lib/repertoire-calendar.mjs';
import {conductorNames,repertoireStatistics} from '../lib/repertoire-statistics.mjs';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleApi} from '../lib/api.ts';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
const cmd=(s,type,payload)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'owner');
const piece=(title='Песня',name='Дирижёр Первый')=>({id:crypto.randomUUID(),title,rehearsedBy:name,conductedBy:''});
const meeting=(id,date='2026-01-04',kind='service',items=[piece()])=>({id,date,kind,items,label:'',participation:'yes',notes:''});
const day=(s,date='2026-01-04')=>calendar(s,date,date);
test('Both entry points share the exact event; same-day meetings and saved songs stay distinct',()=>{
 let s=cmd(initial('Хор'),'event',{eventId:'attendance',date:'2026-01-04',time:'10:00',kind:'service',title:'Собрание'});
 const virtual=calendarMeetings(s,day(s))[0];s=cmd(s,'repertoireSave',{meeting:{...virtual,items:[piece('Из посещаемости')]}});
 s=cmd(s,'repertoireSave',{meeting:meeting('second')});
 assert.equal(day(s).length,2);assert.equal(s.repertoire.meetings[0].eventId,'attendance');assert.equal(day(s)[0].repertoireId,virtual.id);
 assert.equal(calendarMeetings(s,day(s))[1].items[0].title,'Песня');
});
test('Legacy archive reconciliation is one-to-one, explicit links win and reads never rewrite state',()=>{
 const s=initial('Хор');s.events=[{id:'one',date:'2026-01-04',kind:'service',time:'10:00',status:'held',title:'Собрание'},{id:'two',date:'2026-01-04',kind:'service',time:'18:00',status:'planned',title:'Собрание'}];
 s.repertoire={meetings:[meeting('legacy'),{...meeting('linked'),eventId:'one'},meeting('third')],imports:[]};const before=structuredClone(s),events=day(s);
 assert.equal(events.length,3);assert.equal(events.find(e=>e.id==='one').repertoireId,'linked');assert.equal(events.find(e=>e.id==='two').repertoireId,'legacy');assert.equal(events.find(e=>e.id==='repertoire:third').repertoireId,'third');assert.deepEqual(s,before);
});
test('Delete suppresses scheduled regeneration in both calendars, keeps marks, excludes reports, rejects stale editors',()=>{
 let s=initial('Хор');s.schedules=[{from:'2026-01-01',weekday:0,time:'19:00'}];s=cmd(s,'member',{name:'Анна',from:'2020-01-01'});
 const virtual=calendarMeetings(s,day(s))[0];s=cmd(s,'repertoireSave',{meeting:{...virtual,items:[piece()]}});
 s=cmd(s,'marks',{eventId:virtual.eventId,changes:[{memberId:s.members[0].id,value:['present',false,null]}]});s=cmd(s,'eventStatus',{eventId:virtual.eventId,status:'held'});
 const marks=structuredClone(s.marks),saved=s.repertoire.meetings[0];s=cmd(s,'repertoireDelete',{meetingId:saved.id,beforeVersion:1});
 assert.deepEqual(day(s),[]);assert.equal(repertoirePeriod(s,'2026-01').dates.includes('2026-01-04'),true);assert.equal(repertoirePeriod(s,'2026-01').events.some(e=>e.date==='2026-01-04'),false);assert.deepEqual(s.marks,marks);assert.equal(statistics(s,'2026-01-01','2026-12-31').held,0);
 assert.throws(()=>cmd(s,'repertoireSave',{meeting:saved,beforeVersion:1}),e=>e.status===409);assert.throws(()=>cmd(s,'eventStatus',{eventId:virtual.eventId,status:'planned'}),e=>e.status===409);
 assert.deepEqual(s.repertoire.titles,[]);
 const restored=validateImport({format:'choir-import-v1',members:s.members,events:s.events,marks:s.marks,repertoire:s.repertoire});assert.deepEqual(day({...s,...restored}),[]);
});
test('Attendance cancellation remains visible and restorable with repertoire and exact marks intact',()=>{
 let s=initial('Хор');s.repertoire={meetings:[{...meeting('legacy'),version:1}],imports:[]};
 s=cmd(s,'eventStatus',{eventId:'repertoire:legacy',status:'cancelled',reason:'Отмена'});
 assert.equal(day(s).length,1);assert.equal(calendarMeetings(s,day(s))[0].eventStatus,'cancelled');assert.equal(repertoireStatistics(s,'2026','2026-11-22').top.length,0);
 s=cmd(s,'eventStatus',{eventId:'repertoire:legacy',status:'planned'});assert.equal(repertoireStatistics(s,'2026','2026-11-22').top[0].service,1);
});
test('Empty attendance event can be deleted; another event on that date remains',()=>{
 let s=initial('Хор');for(const id of ['a','b'])s=cmd(s,'event',{eventId:id,date:'2026-01-04',time:'19:00'});
 const draft=calendarMeetings(s,day(s))[0];s=cmd(s,'repertoireDelete',{meetingId:draft.id,eventId:draft.eventId,date:draft.date});assert.deepEqual(day(s).map(e=>e.id),['b']);assert.ok(repertoirePeriod(s,'2026-01').dates.includes('2026-01-04'));
});
test('Stale empty editor cannot remove or overwrite newly saved repertoire',()=>{
 let s=cmd(initial('Хор'),'event',{eventId:'a',date:'2026-01-04',time:'19:00'});const draft=calendarMeetings(s,day(s))[0];
 s=cmd(s,'repertoireSave',{meeting:{...draft,items:[piece()]}});
 assert.throws(()=>cmd(s,'repertoireDelete',{meetingId:draft.id,eventId:draft.eventId,date:draft.date}),e=>e.status===409);
 assert.throws(()=>cmd(s,'repertoireSave',{meeting:draft}),e=>e.status===409);
});
test('Statistics separate kinds, years, conductor roles, distinct names, duplicates and the six-calendar-month boundary',()=>{
 let s=initial('Хор');
 const data=[meeting('old','2025-01-01'),meeting('recent','2026-04-01'),meeting('cutoff','2026-05-22','service',[piece('Граница')]),meeting('fresh','2026-05-23','service',[piece('Свежая')]),meeting('rehearsal','2026-11-21','rehearsal',[piece('Песня','Дирижёр Полный, Дирижёр Второй'),piece('Песня','Дирижёр Первый')]),meeting('future','2027-01-01'),meeting('cancel','2026-11-01','service',[piece('Отменена')]),{...meeting('no','2026-01-01'),participation:'no'},meeting('role','2026-01-01','service',[{...piece('Свежая','Дирижёр Второй'),conductedBy:'Дирижёр Пятый'}])];
 for(const m of data)s=cmd(s,'repertoireSave',{meeting:m});s=cmd(s,'eventStatus',{eventId:'repertoire:cancel',status:'cancelled',reason:'Нет встречи'});
 const r=repertoireStatistics(s,'2026','2026-11-22');assert.equal(r.songs.find(x=>x.title==='Песня').totalService,2);assert.equal(r.songs.find(x=>x.title==='Песня').rehearsal,1);assert.deepEqual(r.stale.map(s=>s.title),['Песня']);
 assert.equal(r.conductors.find(c=>c.name==='Дирижёр Первый').rehearsal,1);assert.equal(r.conductors.find(c=>c.name==='Дирижёр Второй').service,0);assert.equal(r.conductors.find(c=>c.name==='Дирижёр Пятый').service,1);assert.equal(r.conductors.some(c=>c.name==='Дирижёр Полный'),true);assert.equal(r.top.some(s=>s.title==='Отменена'),false);
});
test('Conductors persist, validate duplicates, stay private and survive archive roundtrip',()=>{
 let s=cmd(initial('Хор'),'conductorAdd',{name:'  Павел  '});assert.equal(conductorNames(s).length,1);assert.ok(s.conductors.includes('Павел'));assert.throws(()=>cmd(s,'conductorAdd',{name:'павел'}));assert.throws(()=>cmd(s,'conductorAdd',{name:''}));
 const imported=validateImport({format:'choir-import-v1',members:[],events:[],marks:{},conductors:s.conductors});assert.deepEqual(imported.conductors,s.conductors);
});
test('API commits linked meetings atomically; access and revision guards protect deletion and conductor writes',async()=>{
 const db=new DatabaseSync(':memory:');try{for(const file of ['0000_graceful_wasp.sql','0001_song_dictionaries.sql','0002_singing_dictionaries.sql'])db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run('c','owner',JSON.stringify(initial('Хор')),'2026-11-22');const adapter=sqliteAdapter(db);
 const call=async(user,type,payload,revision)=>{const r=await handleApi(new Request('https://choir.test/api/choirs/c/command',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),type,payload,revision})}),adapter,async()=>({userId:user}));return r.status};
 assert.equal(await call('other','conductorAdd',{name:'Павел'},0),403);assert.equal(await call('owner','repertoireSave',{meeting:meeting('api')},0),200);const row=db.prepare('SELECT * FROM choirs').get(),s=JSON.parse(row.state);assert.equal(day(s).length,1);assert.equal(s.repertoire.meetings[0].eventId,s.events[0].id);
 assert.equal(await call('owner','repertoireDelete',{meetingId:'api',beforeVersion:1},0),409);assert.equal(await call('owner','repertoireDelete',{meetingId:'api',beforeVersion:1},1),200);assert.deepEqual(day(JSON.parse(db.prepare('SELECT state FROM choirs').get().state)),[]);
 }finally{db.close()}
});

test('Successive autosaves and old archive indexes only list titles still present in this calendar',()=>{
 const partial='В рука',full='В руках Творца Пр.Удел №4';
 const m=meeting('first','2026-01-04','service',[piece(partial)]);
 let s=cmd(initial('Хор'),'repertoireSave',{meeting:m});
 const report=()=>repertoireStatistics(s,'2026','2026-11-28').songs.map(song=>song.title);
 // Another date can legitimately contain the shorter title.
 s=cmd(s,'repertoireSave',{meeting:{...m,id:'second',date:'2025-01-05'}});
 s=cmd(s,'repertoireSave',{meeting:{...m,items:[{...m.items[0],title:full}]},beforeVersion:1});
 assert.deepEqual(report().sort(),[partial,full].sort());
 s=cmd(s,'repertoireDelete',{meetingId:'second',beforeVersion:1});
 assert.deepEqual(s.repertoire.titles,[full]);
 s.repertoire.titles.push(partial); // An older client or backup may still have the sticky index.
 assert.deepEqual(report(),[full]);
 const imported=validateImport({format:'choir-import-v1',members:[],events:s.events,marks:{},repertoire:s.repertoire});
 assert.deepEqual(imported.repertoire.titles,[full]);
 s=cmd(s,'repertoireSave',{meeting:{...m,items:[]},beforeVersion:2});
 assert.deepEqual(report(),[]);assert.deepEqual(s.repertoire.titles,[]);
});

test('Legacy entries linked to hidden events are excluded for owners and repertoire-only helpers',async()=>{
 const {visibleState,permissionsAt}=await import('../lib/permissions.mjs');
 const s=initial('Хор'),m=meeting('hidden','2026-01-04','service',[piece('Лишнее')]);
 s.events=[{id:'removed',date:m.date,time:'10:00',title:'Собрание',kind:'service',status:'planned',deleted:true}];
 s.repertoire={meetings:[{...m,eventId:'removed'},meeting('visible','2026-01-11')],titles:['Лишнее'],imports:[]};
 const helper=visibleState(s,{...permissionsAt('none'),repertoire:'view'});
 for(const state of [s,helper])assert.deepEqual(repertoireStatistics(state,'2026','2026-11-28').songs.map(x=>x.title),['Песня']);
});
