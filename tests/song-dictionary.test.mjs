import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {handleApi} from '../lib/api.ts';
import {initial} from '../lib/domain.mjs';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {rememberSongTitles} from '../lib/song-dictionary.mjs';
import {rememberSingingTitles} from '../lib/singing-dictionary.mjs';
import {readFileSync} from 'node:fs';
import {splitSingingDictionary} from '../scripts/split-singing-dictionary.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../drizzle/0000_graceful_wasp.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('../drizzle/0001_song_dictionaries.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('../drizzle/0002_singing_dictionaries.sql',import.meta.url),'utf8'));
 const adapter=sqliteAdapter(db);
 function choir(id,owner,titles=[]){const state=initial(id);state.repertoire={meetings:[],imports:[],titles};db.prepare('INSERT INTO choirs VALUES(?,?,?,0,?)').run(id,owner,JSON.stringify(state),'2026-11-22');}
 async function call(user,path,body){const response=await handleApi(new Request('https://choir.test/api/'+path,{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})}),adapter,async()=>user?{userId:user}:null);return {status:response.status,data:await response.json()};}
 async function command(user,id,type,payload,options={}){const row=db.prepare('SELECT * FROM choirs WHERE id=?').get(id);return call(user,'choirs/'+id+'/command',{id:crypto.randomUUID(),revision:row.revision,type,payload,...options});}
 const meeting=(title,id='meeting')=>({id,date:'2026-11-22',kind:'rehearsal',label:'',participation:'unknown',notes:'',items:[{id:'song',title,rehearsedBy:'',conductedBy:''}]});
 return {db,adapter,choir,call,command,meeting};
}

const singingDay=(value,id='service')=>({id,date:'2026-11-22',regent:'',pianist:'',items:[{id:'song',value,regent:'',pianist:''}]});

test('Repair seeds singing and removes only proven contamination, preserving old and current choir titles',()=>{
 const f=fixture(),baseline=fixture();try{
  f.choir('a','alice',['Совпадение']);
  baseline.db.prepare('INSERT INTO song_dictionaries VALUES(?,?)').run('alice',JSON.stringify(['Старое название']));
  const names=['Новое общее','Старое название','Совпадение','Только хор'];
  f.db.prepare('INSERT INTO song_dictionaries VALUES(?,?)').run('alice',JSON.stringify(names));
  const state=JSON.parse(f.db.prepare('SELECT state FROM choirs').get().state);
  state.singing={days:names.slice(0,3).map((t,i)=>singingDay(t,String(i)))};
  f.db.prepare('UPDATE choirs SET state=?').run(JSON.stringify(state));
  const rows=f.db.prepare('SELECT * FROM choirs').all();
  const plan=splitSingingDictionary(f.db,baseline.db);
  assert.deepEqual(plan,[{historicalSinging:3,moved:1,retained:3}]);
  assert.deepEqual(JSON.parse(f.db.prepare('SELECT titles FROM song_dictionaries').get().titles),names);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM singing_dictionaries').get().n,0);
  assert.deepEqual(splitSingingDictionary(f.db,baseline.db,{apply:true}),plan);
  const dictionary=f.db.prepare('SELECT * FROM singing_dictionaries').all();
  assert.deepEqual(JSON.parse(dictionary[0].titles).sort(),names.slice(0,3).sort());
  assert.deepEqual(JSON.parse(f.db.prepare('SELECT titles FROM song_dictionaries').get().titles),names.slice(1));
  assert.equal(splitSingingDictionary(f.db,baseline.db,{apply:true})[0].moved,0);
  assert.deepEqual(f.db.prepare('SELECT * FROM singing_dictionaries').all(),dictionary);
  assert.deepEqual(f.db.prepare('SELECT * FROM choirs').all(),rows);
 }finally{f.db.close();baseline.db.close()}
});

test('Historical singing names join only the singing dictionary without writing or including book numbers/deleted services',async()=>{
 const f=fixture();try{
  f.choir('a','alice');f.choir('a2','alice');f.choir('b','bob');
  const state=JSON.parse(f.db.prepare('SELECT state FROM choirs WHERE id=?').get('a').state);
  state.editors=['bob'];state.singing={regents:[],pianists:[],days:[singingDay('Старинная песня'),singingDay('001','number'),{...singingDay('Удалённая','deleted'),deleted:true}]};
  f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(state),'a');
  const before=f.db.prepare('SELECT * FROM choirs ORDER BY id').all();
  assert.deepEqual((await f.call('alice','choirs/a2')).data.singingTitles,['Старинная песня']);
  assert.deepEqual((await f.call('bob','choirs/a')).data.singingTitles,[]);
  assert.deepEqual(f.db.prepare('SELECT * FROM choirs ORDER BY id').all(),before);
 }finally{f.db.close()}
});

test('Singing saves remember titles across reload, replacement, deletion and own choirs',async()=>{
 const f=fixture();try{
  f.choir('a','alice');f.choir('a2','alice');f.choir('b','bob');
  assert.equal((await f.command('alice','a','singingSave',{day:singingDay('  Новая   песня  '),beforeVersion:null})).status,200);
  assert.equal((await f.command('alice','a','singingSave',{day:singingDay('001'),beforeVersion:1})).status,200);
  assert.equal((await f.command('alice','a','singingDelete',{serviceId:'service',beforeVersion:2})).status,200);
  assert.deepEqual((await f.call('alice','choirs/a2')).data.singingTitles,['Новая песня']);
  assert.deepEqual((await f.call('alice','choirs/a2')).data.songTitles,[]);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM song_dictionaries').get().n,0);
  assert.deepEqual(JSON.parse(f.db.prepare('SELECT titles FROM singing_dictionaries WHERE user_id=?').get('alice').titles),['Новая песня']);
  assert.deepEqual((await f.call('bob','choirs/b')).data.singingTitles,[]);
 }finally{f.db.close()}
});

test('Both dictionaries stay separate through a full import, saves and repertoire renames',async()=>{
 const f=fixture();try{
  f.choir('a','alice');f.choir('a2','alice');
  const data={format:'choir-import-v1',members:[],events:[],marks:{},
   repertoire:{meetings:[f.meeting('Только хор')],imports:[],titles:['Общее название']},
   singing:{days:[singingDay('Только общее пение'),singingDay('Общее название','same'),singingDay('1','number')],regents:[],pianists:[]}};
  assert.equal((await f.command('alice','a','import',{data})).status,200);
  let doc=(await f.call('alice','choirs/a2')).data;
  assert.deepEqual(doc.songTitles,['Общее название','Только хор']);
  assert.deepEqual(doc.singingTitles,['Общее название','Только общее пение']);
  const singing=f.db.prepare('SELECT * FROM singing_dictionaries').all();
  const singingState=JSON.parse(f.db.prepare('SELECT state FROM choirs WHERE id=?').get('a').state).singing;
  assert.equal((await f.command('alice','a','repertoireSave',{meeting:f.meeting('Новая хоровая'),beforeVersion:1})).status,200);
  assert.equal((await f.command('alice','a','repertoireTitleRename',{before:'Общее название',title:'Переименовано для хора',beforeTitleVersion:0})).status,200);
  assert.deepEqual(f.db.prepare('SELECT * FROM singing_dictionaries').all(),singing);
  assert.deepEqual(JSON.parse(f.db.prepare('SELECT state FROM choirs WHERE id=?').get('a').state).singing,singingState);
  const repertoire=f.db.prepare('SELECT * FROM song_dictionaries').all();
  assert.equal((await f.command('alice','a','singingSave',{day:singingDay('Новое общее пение'),beforeVersion:1})).status,200);
  assert.deepEqual(f.db.prepare('SELECT * FROM song_dictionaries').all(),repertoire);
  doc=(await f.call('alice','choirs/a2')).data;
  assert.ok(!doc.songTitles.includes('Новое общее пение'));
  assert.ok(!doc.singingTitles.includes('Новая хоровая'));
  assert.ok(!doc.singingTitles.includes('Переименовано для хора'));
 }finally{f.db.close()}
});

test('Failure of either import dictionary rolls back the choir and both dictionaries',async()=>{
 const f=fixture();try{
  f.choir('a','alice');const original=f.db.prepare('SELECT * FROM choirs').get();
  const write=(fn,title)=>fn(f.adapter,'alice',[title],'a',1,'updated');
  await assert.rejects(()=>f.adapter.batch([
   f.adapter.prepare("UPDATE choirs SET state='updated',revision=1 WHERE id='a'"),
   write(rememberSongTitles,'Хор'),write(rememberSingingTitles,'Общее'),
   f.adapter.prepare('INSERT INTO missing_table VALUES(1)')
  ]));
  assert.deepEqual(f.db.prepare('SELECT * FROM choirs').get(),original);
  for(const table of ['song_dictionaries','singing_dictionaries'])assert.equal(f.db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n,0);
  await f.adapter.batch([write(rememberSingingTitles,'Проигранная гонка')]);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM singing_dictionaries').get().n,0);
 }finally{f.db.close()}
});

test('Rejected, stale or replayed singing saves do not teach titles',async()=>{
 const f=fixture();try{
  f.choir('a','alice');
  const cmd={id:'unique-singing',revision:0,type:'singingSave',payload:{day:singingDay('Принятая'),beforeVersion:null}};
  assert.equal((await f.call('alice','choirs/a/command',cmd)).status,200);
  const before=f.db.prepare('SELECT * FROM singing_dictionaries').all();
  assert.equal((await f.call('alice','choirs/a/command',{...cmd,payload:{...cmd.payload,day:singingDay('Подмена')}})).status,200);
  assert.equal((await f.command('alice','a','singingSave',{day:singingDay('Устаревшая'),beforeVersion:null})).status,409);
  assert.equal((await f.command('alice','a','singingSave',{day:singingDay('Старая ревизия'),beforeVersion:1},{revision:0})).status,409);
  assert.equal((await f.command('bob','a','singingSave',{day:singingDay('Чужая'),beforeVersion:1})).status,403);
  assert.equal((await f.command('alice','a','singingSave',{day:singingDay('999999'),beforeVersion:1})).status,400);
  assert.deepEqual(f.db.prepare('SELECT * FROM singing_dictionaries').all(),before);
 }finally{f.db.close()}
});

test('Helpers remember singing in their own account and full imports remember free titles',async()=>{
 const f=fixture();try{
  f.choir('a','alice');f.choir('b','bob');f.choir('c','carol');
  const state=JSON.parse(f.db.prepare('SELECT state FROM choirs WHERE id=?').get('a').state);state.editors=['bob'];
  f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(state),'a');
  assert.equal((await f.command('bob','a','singingSave',{day:singingDay('Песня помощника'),beforeVersion:null})).status,200);
  assert.deepEqual((await f.call('bob','choirs/b')).data.singingTitles,['Песня помощника']);
  assert.deepEqual((await f.call('carol','choirs/c')).data.singingTitles,[]);
  assert.equal((await f.command('carol','c','import',{data:{format:'choir-import-v1',members:[],events:[],marks:{},singing:{regents:[],pianists:[],days:[singingDay('Из календаря'),singingDay('1','number')]}}})).status,200);
  assert.deepEqual(JSON.parse(f.db.prepare('SELECT titles FROM singing_dictionaries WHERE user_id=?').get('carol').titles),['Из календаря']);
 }finally{f.db.close()}
});

test('Existing titles follow their owner across choirs; no leakage to another owner or helper',async()=>{
 const f=fixture();try{
 f.choir('a','alice',['Личная Алисы']);f.choir('a2','alice');f.choir('b','bob',['Личная Боба']);
 const before=f.db.prepare('SELECT * FROM choirs ORDER BY id').all();
 assert.deepEqual((await f.call('alice','choirs/a2')).data.songTitles,['Личная Алисы']);
 assert.deepEqual((await f.call('bob','choirs/b')).data.songTitles,['Личная Боба']);
 assert.equal((await f.call('bob','choirs/a')).status,403);
 assert.equal((await f.call(null,'choirs/a')).status,401);
 assert.deepEqual(f.db.prepare('SELECT * FROM choirs ORDER BY id').all(),before);
 const state=JSON.parse(before.find(row=>row.id==='a').state);state.editors=['bob'];
 f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(state),'a');
 assert.deepEqual((await f.call('bob','choirs/a')).data.songTitles,['Личная Боба']);
 }finally{f.db.close()}
});

test('Save, replace, delete, and reload retain personal names across own choirs only',async()=>{
 const f=fixture();try{
 f.choir('a','alice');f.choir('a2','alice');f.choir('b','bob');
 assert.equal((await f.command('alice','a','repertoireSave',{meeting:f.meeting('Первая песня'),beforeVersion:null})).status,200);
 assert.equal((await f.command('alice','a','repertoireSave',{meeting:f.meeting('Вторая песня'),beforeVersion:1})).status,200);
 assert.equal((await f.command('alice','a','repertoireDelete',{meetingId:'meeting',beforeVersion:2})).status,200);
 assert.deepEqual((await f.call('alice','choirs/a2')).data.songTitles,['Вторая песня','Первая песня']);
 assert.deepEqual((await f.call('bob','choirs/b')).data.songTitles,[]);
 assert.deepEqual(JSON.parse(f.db.prepare('SELECT state FROM choirs WHERE id=?').get('a2').state).repertoire.titles,[]);
 // Simulate another request after reload; persistence comes from SQLite, not UI memory.
 assert.ok(JSON.parse(f.db.prepare('SELECT titles FROM song_dictionaries WHERE user_id=?').get('alice').titles).includes('Первая песня'));
 }finally{f.db.close()}
});

test('Helpers learn their own saves; imports teach the importing account',async()=>{
 const f=fixture();try{
 f.choir('shared','alice',['Архив владельца']);f.choir('b','bob');f.choir('c','carol');
 const state=JSON.parse(f.db.prepare('SELECT state FROM choirs WHERE id=?').get('shared').state);state.editors=['bob'];f.db.prepare('UPDATE choirs SET state=? WHERE id=?').run(JSON.stringify(state),'shared');
 assert.equal((await f.command('bob','shared','repertoireSave',{meeting:f.meeting('Песня помощника'),beforeVersion:null})).status,200);
 assert.deepEqual((await f.call('bob','choirs/b')).data.songTitles,['Песня помощника']);
 assert.deepEqual((await f.call('carol','choirs/c')).data.songTitles,[]);
 const data={format:'choir-repertoire-v1',sourceId:'book',meetings:[f.meeting('Из импорта','imported')]};
 assert.equal((await f.command('alice','shared','repertoireImport',{data})).status,200);
 assert.ok((await f.call('alice','choirs/shared')).data.songTitles.includes('Из импорта'));
 assert.equal((await f.call('bob','choirs/b')).data.songTitles.includes('Из импорта'),false);
 assert.equal((await f.command('carol','c','import',{data:{format:'choir-import-v1',members:[],events:[],marks:{},repertoire:{meetings:[f.meeting('Из архива')],imports:[],titles:['Сохранено в архиве']}}})).status,200);
 assert.deepEqual((await f.call('carol','choirs/c')).data.songTitles,['Из архива','Сохранено в архиве']);
 }finally{f.db.close()}
});

test('Rejected, stale, or replayed saves never append new personal titles',async()=>{
 const f=fixture();try{
 f.choir('a','alice');f.choir('b','bob');
 const cmd={id:'unique',revision:0,type:'repertoireSave',payload:{meeting:f.meeting('Принятая'),beforeVersion:null}};
 assert.equal((await f.call('alice','choirs/a/command',cmd)).status,200);
 const dictionary=f.db.prepare('SELECT * FROM song_dictionaries').all();
 assert.equal((await f.call('alice','choirs/a/command',{...cmd,payload:{...cmd.payload,meeting:f.meeting('Подмена повтора')}})).status,200);
 assert.equal((await f.command('alice','a','repertoireSave',{meeting:f.meeting('Устаревшая'),beforeVersion:null})).status,409);
 assert.equal((await f.command('alice','a','repertoireSave',{meeting:f.meeting('Устаревшая ревизия'),beforeVersion:1},{revision:0})).status,409);
 assert.equal((await f.command('bob','a','repertoireSave',{meeting:f.meeting('Чужая'),beforeVersion:1})).status,403);
 assert.equal((await f.command('alice','a','repertoireSave',{meeting:f.meeting(''),beforeVersion:1})).status,400);
 assert.deepEqual(f.db.prepare('SELECT * FROM song_dictionaries').all(),dictionary);
 }finally{f.db.close()}
});

test('Atomic guarded writes roll back on failure, skip lost revisions, and union concurrent additions',async()=>{
 const f=fixture();try{
 f.choir('a','alice');const original=f.db.prepare('SELECT * FROM choirs').get();
 const statement=title=>rememberSongTitles(f.adapter,'alice',[title],'a',1,'updated');
 await assert.rejects(()=>f.adapter.batch([
  f.adapter.prepare('UPDATE choirs SET state=?,revision=1 WHERE id=?').bind('updated','a'),
  statement('Не сохранять'),f.adapter.prepare('INSERT INTO missing_table VALUES(1)')
 ]));
 assert.deepEqual(f.db.prepare('SELECT * FROM choirs').get(),original);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM song_dictionaries').get().n,0);
 await f.adapter.batch([f.adapter.prepare('UPDATE choirs SET revision=revision+1 WHERE revision=-1'),statement('Проигравшая гонку')]);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM song_dictionaries').get().n,0);
 f.db.prepare("UPDATE choirs SET state='updated',revision=1").run();
 await Promise.all(['Одна','Другая','Одна'].map(title=>f.adapter.batch([statement(title)])));
 assert.deepEqual(JSON.parse(f.db.prepare('SELECT titles FROM song_dictionaries').get().titles).sort(),['Другая','Одна']);
 }finally{f.db.close()}
});
