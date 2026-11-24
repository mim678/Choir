import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {initial,applyCommand} from '../lib/domain.mjs';
import {repertoireStatistics} from '../lib/repertoire-statistics.mjs';
import {handleApi} from '../lib/api.ts';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {rememberSongTitles} from '../lib/song-dictionary.mjs';

const old='Когда смотрю на голубое сестры',target='Когда смотрю на голубое небо';
const piece=(title,id)=>({id,title,rehearsedBy:'Дирижёр Пятый',conductedBy:'Дирижёр Первый'});
function fixture(){
 const s=initial('Хор');s.editors=['helper'];s.marks={kept:{member:['present',false,null]}};
 s.repertoire={titles:[old,target,'Только в словаре'],imports:['original'],meetings:[
  {id:'a',date:'2024-01-07',kind:'service',participation:'yes',label:'',notes:'Заметка',version:3,source:{rows:[{text:old}]},items:[piece(old,'a1'),piece(target,'a2')]},
  {id:'b',date:'2025-01-05',kind:'service',participation:'yes',label:'',notes:'',version:2,items:[piece(old.toUpperCase(),'b1')]},
  {id:'c',date:'2026-01-01',kind:'rehearsal',participation:'no',label:'',notes:'',version:1,items:[piece(old,'c1')]},
  {id:'d',date:'2028-01-01',kind:'service',participation:'unknown',label:'',notes:'',version:5,items:[piece('Другое','d1'),piece(old,'d2')]},
  {id:'e',date:'2026-02-01',kind:'rehearsal',participation:'yes',label:'',notes:'',version:7,items:[piece('Другое','e1')]}
 ]};return s;
}
const cmd=(before=old,title=target,version=0)=>({id:crypto.randomUUID(),type:'repertoireTitleRename',payload:{before,title,beforeTitleVersion:version}});
test('Global merge updates every year, future/nonparticipating entries, catalog and deduplicated statistics without losing performances',()=>{
 const s=fixture(),copy=structuredClone(s),next=applyCommand(s,cmd(),'owner');
 assert.deepEqual(s,copy);assert.deepEqual(next.marks,s.marks);assert.deepEqual(next.events,s.events);
 assert.deepEqual(next.repertoire.meetings.map(m=>m.items.length),[2,1,1,2,1]);
 assert.deepEqual(next.repertoire.meetings.map(m=>m.version),[4,3,2,6,7]);
 for(let i=0;i<4;i++){const m=next.repertoire.meetings[i];assert.equal(m.items.at(-1).title,target);assert.equal(m.items.at(-1).conductedBy,'Дирижёр Первый');assert.equal(m.date,s.repertoire.meetings[i].date)}
 assert.deepEqual(next.repertoire.meetings[0].source,s.repertoire.meetings[0].source);
 assert.deepEqual(next.repertoire.titles.sort(),['Другое','Только в словаре',target].sort());assert.equal(next.repertoire.titleVersion,1);
 const report=repertoireStatistics(next,'2024','2026-11-22'),song=report.songs.find(s=>s.title===target);
 assert.equal(report.songs.some(s=>s.title===old),false);assert.equal(song.totalService,2);assert.equal(song.service,1);
 assert.equal(report.conductors.find(c=>c.name==='Дирижёр Первый').serviceSongs,1);
 assert.deepEqual(applyCommand(next,{...cmd(),id:next.applied.at(-1)},'owner'),next);
 assert.throws(()=>applyCommand(next,{id:'stale-meeting',type:'repertoireSave',payload:{meeting:s.repertoire.meetings[0],beforeVersion:3}},'owner'),e=>e.status===409);
});
test('Plain rename, catalog-only entry, spelling normalization and formatted legacy references use the visible song identity',()=>{
 let s=applyCommand(fixture(),cmd('Только в словаре','Новое название'),'helper',false);
 assert.ok(s.repertoire.titles.includes('Новое название'));assert.deepEqual(s.repertoire.meetings,fixture().repertoire.meetings);
 s=applyCommand(s,cmd(old,'  Новое   название  ',1),'owner');assert.equal(s.repertoire.titles.filter(t=>t==='Новое название').length,1);
 const legacy=fixture();legacy.repertoire.titles=['Песня 1 том №1'];legacy.repertoire.meetings[0].items=[piece('Песня (1 том 1)','legacy')];
 const next=applyCommand(legacy,cmd('Песня (т.1 №1)','Ёлка'),'owner');assert.equal(next.repertoire.meetings[0].items[0].title,'Ёлка');
 const updated=applyCommand(next,cmd('елка','Елка',1),'owner');assert.equal(updated.repertoire.meetings[0].items[0].title,'Елка');
});
test('Stale title dialogs, absent titles and invalid names cannot mutate the state',()=>{
 const s=fixture(),copy=structuredClone(s);
 for(const c of [cmd(old,'',0),cmd(old,'x'.repeat(501),0),cmd('Missing',target),cmd(old,target,2),{...cmd(),payload:{before:old,title:target}}])assert.throws(()=>applyCommand(s,c,'owner'));
 assert.deepEqual(s,copy);
 const next=applyCommand(s,cmd(old,'Renamed'),'owner');assert.throws(()=>applyCommand(next,cmd(target,'Another'),'owner'),e=>e.status===409);
});

test('API rename is authorized, atomic with personal dictionary, idempotent and isolated from other choirs/accounts',async()=>{
 const db=new DatabaseSync(':memory:');try{
  for(const f of ['0000_graceful_wasp.sql','0001_song_dictionaries.sql','0002_singing_dictionaries.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
  const adapter=sqliteAdapter(db),s=fixture();
  for(const [id,owner,state] of [['a','owner',s],['b','owner',initial('Другой хор')],['c','outsider',initial('Чужой хор')]])db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run(id,owner,JSON.stringify(state),'2026-11-22');
  for(const user of ['owner','outsider'])db.prepare('INSERT INTO song_dictionaries VALUES(?,?)').run(user,JSON.stringify([old,old.toUpperCase(),target,'Личное']));
  const call=async(user,command)=>{const r=await handleApi(new Request('https://choir.test/api/choirs/a/command',{method:'POST',body:JSON.stringify(command)}),adapter,async()=>user?{userId:user}:null);return {status:r.status,data:await r.json()}};
  const c={...cmd(),revision:0},others=db.prepare("SELECT * FROM choirs WHERE id!='a'").all(),outside=db.prepare("SELECT * FROM song_dictionaries WHERE user_id='outsider'").get();
  assert.equal((await call(null,c)).status,401);assert.equal((await call('outsider',c)).status,403);
  assert.equal((await call('owner',{...c,revision:9})).status,409);
  assert.equal((await call('owner',c)).status,200);
  const after=db.prepare("SELECT * FROM choirs WHERE id='a'").get();assert.equal(after.revision,1);
  assert.deepEqual(JSON.parse(db.prepare("SELECT titles FROM song_dictionaries WHERE user_id='owner'").get().titles).sort(),['Личное',target].sort());
  assert.equal((await call('owner',{...c,payload:{...c.payload,title:'Replay'}})).status,200);assert.deepEqual(db.prepare("SELECT * FROM choirs WHERE id='a'").get(),after);
  assert.equal((await call('owner',{...cmd(target,'Stale'),revision:1})).status,409);
  assert.deepEqual(db.prepare("SELECT * FROM choirs WHERE id!='a'").all(),others);assert.deepEqual(db.prepare("SELECT * FROM song_dictionaries WHERE user_id='outsider'").get(),outside);
  assert.equal((await call('helper',{...cmd(target,'Помощник',1),revision:1})).status,200);
  // A lost revision and a rolled-back transaction must not remove dictionary names.
  const before=db.prepare('SELECT * FROM song_dictionaries ORDER BY user_id').all();
  await adapter.batch([rememberSongTitles(adapter,'owner',['Lost'],'a',99,'absent',[target])]);
  await assert.rejects(()=>adapter.batch([rememberSongTitles(adapter,'owner',['Rollback'],'a',2,db.prepare("SELECT state FROM choirs WHERE id='a'").get().state,[target]),adapter.prepare('INSERT INTO missing VALUES(1)')]));
  assert.deepEqual(db.prepare('SELECT * FROM song_dictionaries ORDER BY user_id').all(),before);
 }finally{db.close()}
});
