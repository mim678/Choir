import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {initial,applyCommand,calendar,statistics,publicReport} from '../lib/domain.mjs';
import {COLLECTIVE_TYPES,collectiveType} from '../lib/collective-type.mjs';
import {accessFor,permissionsAt,visibleState} from '../lib/permissions.mjs';
import {exportArchive} from '../lib/archive-data.mjs';
import {choirAnalytics} from '../lib/choir-analytics.mjs';
import {repertoireStatistics} from '../lib/repertoire-statistics.mjs';
import {eventLabel,setLanguage,tr,messages,setCollectiveType,getCollectiveType,withCollectiveType,translated} from '../lib/i18n.mjs';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {sample} from './archive-fixture.mjs';

test('legacy defaults to choir; choosing a type only adds presentation metadata',()=>{
 assert.equal(collectiveType({}), 'choir');
 assert.equal(initial('Choir').collectiveType,'choir');
 for(const type of COLLECTIVE_TYPES)assert.equal(initial('Collective',undefined,type).collectiveType,type);
 for(const type of [null,'band',{},['orchestra']])assert.throws(()=>initial('Invalid',undefined,type),/тип коллектива/);
});

test('changing type preserves the roster, history, reports and permissions; ordinary settings preserve the existing type',t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-27T12:00:00Z')});
 const old=sample(5,12);delete old.collectiveType;
 const payload={name:old.name,timezone:old.timezone,lateEnabled:old.lateEnabled};
 const command={id:'presentation-settings-regression',type:'settings',payload};
 const nextOld=applyCommand(old,command,'owner');
 assert.ok(!Object.hasOwn(nextOld,'collectiveType'));
 const from='2026-01-01',to='2026-12-31',stats=statistics(old,from,to);
 for(const type of COLLECTIVE_TYPES){
  const next=applyCommand(old,{...command,payload:{...payload,collectiveType:type}},'owner');
  assert.equal(collectiveType(next),type);
  const stored={...next};delete stored.collectiveType;
  assert.deepEqual(stored,nextOld);
  assert.deepEqual(calendar(old,from,to),calendar(next,from,to));
  assert.deepEqual(stats,statistics(next,from,to));
  assert.deepEqual(choirAnalytics(old,stats),choirAnalytics(next,stats));
  assert.deepEqual(repertoireStatistics(old,2026,to),repertoireStatistics(next,2026,to));
  assert.deepEqual(accessFor(old,'helper',false),accessFor(next,'helper',false));
  const saved=applyCommand(next,{...command,id:'later-settings'},'owner');
  assert.equal(saved.collectiveType,next.collectiveType);
 }
});

test('helpers, public links and archives carry presentation type without changing source data',()=>{
 for(const type of [undefined,...COLLECTIVE_TYPES]){
  const s=sample(4,8);if(type)s.collectiveType=type;else delete s.collectiveType;
  const before=JSON.stringify(s),access=permissionsAt('view');
  assert.equal(visibleState(s,access,false).collectiveType,type||'choir');
  assert.equal(publicReport(s,'2026-01-01','2026-12-31').collectiveType,type||'choir');
  const archive=exportArchive(s,{access,owner:true,from:'2026-01-01',to:'2026-12-31'});
  assert.equal(archive.collectiveType,type||'choir');
  assert.deepEqual(archive.members,s.members);assert.deepEqual(archive.marks,s.marks);
  assert.equal(JSON.stringify(s),before);
 }
});

test('all existing choir copy stays byte-identical in RU/EN/DE, and switching restores it',()=>{
 const config=translated({title:'Состав хора'});
 for(const language of ['ru','en','de']){
  setCollectiveType('orchestra');assert.notEqual(tr('Добавить хориста',[],language),language==='ru'?'Добавить хориста':messages['Добавить хориста'][language]);
  setCollectiveType('choir');
  for(const [source,value]of Object.entries(messages))assert.equal(tr(source,[],language),language==='ru'?source:value[language],source);
 }
 setCollectiveType('orchestra');assert.equal(config.title,'Состав коллектива');
 assert.equal(withCollectiveType({},()=>config.title),'Состав хора');
 assert.equal(getCollectiveType(),'orchestra');setCollectiveType('choir');
});

test('neutral copy changes only fixed strings; user values and error parameters stay intact',()=>{
 setCollectiveType('orchestra');
 try{
  assert.equal(tr('Добавить хориста'),'Добавить участника');
  assert.equal(tr('Спевка'),'Репетиция');assert.equal(tr('Хор'),'Хор','creation option stays explicit');
  assert.equal(tr('Хор Спевка — название пользователя'),'Хор Спевка — название пользователя');
  const template='Хорист «{0}» не найден. Добавьте его в состав с датой начала участия, затем ответьте здесь.';
  assert.equal(tr(template,['Хор Спевка']),'Участник «Хор Спевка» не найден. Добавьте его в состав с датой начала участия, затем ответьте здесь.');
  assert.equal(tr(template.replace('{0}','Хор Спевка')),'Участник «Хор Спевка» не найден. Добавьте его в состав с датой начала участия, затем ответьте здесь.');
  assert.equal(tr('Add singer',[],'en'),'Add member');
  for(const format of ['choir-import-v1','choir-repertoire-v1'])for(const language of ['ru','en','de']){const source=format==='choir-import-v1'?'Нужен файл импорта '+format:'Нужен архив '+format;assert.ok(tr(source,[],language).includes(format));}
  const variants=JSON.parse(fs.readFileSync('lib/locales/orchestra.json','utf8'));
  const slots=s=>[...s.matchAll(/\{(\d+)\}/g)].map(m=>m[1]).sort();
  for(const [source,values]of Object.entries(variants))for(const language of ['ru','en','de']){
   assert.ok(messages[source],source);assert.ok(values[language]);assert.deepEqual(slots(values[language]),slots(source));
  }
 }finally{setCollectiveType('choir');}
});

test('generated event headings follow the active group and language, identical user titles stay literal',()=>{
 const date='2026-01-03';
 const command=(s,type,payload)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'owner');
 const meeting=(id,label)=>({id,date,kind:'service',label,notes:'',items:[],participation:'unknown'});
 let state=initial('Проверка',undefined,'children');
 state=command(state,'repertoireSave',{meeting:meeting('unlabelled','')});
 state=command(state,'repertoireSave',{meeting:meeting('named','Собрание')});
 for(const id of ['unlabelled','named'])state=command(state,'eventStatus',{eventId:'repertoire:'+id,status:'held'});
 state=command(state,'event',{eventId:'translated',date,time:'11:00',kind:'service',title:'Service',systemTitle:'Собрание'});
 assert.throws(()=>command(state,'event',{date,time:'18:00',kind:'service',title:'Choice',systemTitle:'Спевка'}));
 const virtual={...state,events:[]};
 const projections=[calendar(state,date,date),calendar(virtual,date,date),statistics(state,date,date).events,publicReport(state,date,date).stats.events,
  visibleState(state,{...permissionsAt('none'),repertoire:'view'},false).events];
 try{
  for(const lang of ['ru','de','en']){
   setLanguage(lang);
   for(const type of COLLECTIVE_TYPES){
    setCollectiveType(type);
    const group=!['choir','orchestra'].includes(type);
    for(const events of projections){
     const named=events.find(e=>e.title==='Собрание'&&!e.systemTitle),automatic=events.find(e=>e.title==='Собрание'&&e.systemTitle);
     assert.equal(eventLabel(named),'Собрание');
     assert.equal(eventLabel(automatic),group?tr('Собрание'):'Собрание');
    }
    const translated=state.events.find(e=>e.id==='translated');
    assert.equal(eventLabel(translated),group?tr('Собрание'):'Service');
   }
  }
 }finally{setCollectiveType('choir');setLanguage('ru');}
});

test('creation API requires an explicit type and only the owner can change a saved type',async()=>{
 const {handleApi}=await import('../lib/api.ts');
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE choirs(id TEXT PRIMARY KEY,owner TEXT,state TEXT,revision INTEGER DEFAULT 0,created_at TEXT);CREATE TABLE song_dictionaries(user_id TEXT PRIMARY KEY,titles TEXT);CREATE TABLE singing_dictionaries(user_id TEXT PRIMARY KEY,titles TEXT)');
 const s=sample(4,8);delete s.collectiveType;s.editors=['helper'];
 const insert=db.prepare('INSERT INTO choirs VALUES(?,?,?,?,?)');
 insert.run('legacy','owner',JSON.stringify(s),7,'2026-01-01');
 const snapshot=id=>db.prepare('SELECT * FROM choirs WHERE id=?').get(id);
 const before=snapshot('legacy'),adapter=sqliteAdapter(db);
 const request=(url,body,user='owner')=>handleApi(new Request('http://localhost/api/'+url,{method:body?'POST':'GET',...(body?{body:JSON.stringify(body),headers:{Origin:'http://localhost'}}:{})}),adapter,async()=>({userId:user}));
 try{
  for(const type of COLLECTIVE_TYPES){
   const response=await request('choirs',{name:'Название владельца',collectiveType:type});assert.equal(response.status,201);
   const {id}=await response.json();const doc=await(await request('choirs/'+id)).json();assert.equal(doc.state.collectiveType,type);assert.equal(doc.state.name,'Название владельца');
   assert.equal((await request('choirs/'+id,undefined,'another-owner')).status,403);
  }
  const n=db.prepare('SELECT count(*) n FROM choirs').get().n;
  for(const type of [undefined,'','wrong',null,{},['choir']])assert.equal((await request('choirs',{name:'Invalid',collectiveType:type})).status,400);
  assert.equal(db.prepare('SELECT count(*) n FROM choirs').get().n,n);
  await request('choirs/legacy');assert.deepEqual(snapshot('legacy'),before);
  const command=(patch,user,revision=7)=>request('choirs/legacy/command',{
   id:crypto.randomUUID(),type:'settings',revision,payload:{name:s.name,timezone:s.timezone,lateEnabled:s.lateEnabled,...patch}
  },user);
  assert.equal((await command({collectiveType:'children'},'helper')).status,403);
  assert.equal((await command({name:'Other name',collectiveType:'invalid'})).status,400);
  assert.deepEqual(snapshot('legacy'),before);
  assert.equal((await command({collectiveType:'youth',beforeCollectiveType:'choir'})).status,200);
  const after=snapshot('legacy');
  assert.equal(after.revision,8);
  const updated=JSON.parse(after.state);
  assert.equal(updated.collectiveType,'youth');
  assert.deepEqual({...updated,collectiveType:undefined,applied:s.applied,audit:s.audit},{...s,collectiveType:undefined});
  assert.equal((await command({collectiveType:'other',beforeCollectiveType:'choir'},'owner',8)).status,409);
  assert.deepEqual(snapshot('legacy'),after);
 }finally{db.close();}
});

test('PDF chooses wording from its own archive and preserves all saved data',async()=>{
 const {createArchivePdf}=await import('../lib/archive-pdf.mjs');
 const s=sample(3,5);s.collectiveType='orchestra';
 const archive=exportArchive(s,{access:permissionsAt('edit'),owner:true,from:'2026-01-01',to:'2026-12-31'}),before=JSON.stringify(archive);
 const fonts=Object.fromEntries([['normal','Regular'],['bold','Bold']].map(([key,file])=>[key,fs.readFileSync('public/fonts/ArchiveSans-'+file+'.ttf').toString('base64')]));
 setCollectiveType('choir');
 for(const kind of ['attendance','members','statistics','settings','repertoire','singing'])assert.ok(createArchivePdf(archive,kind,fonts).getNumberOfPages()>0);
 assert.equal(getCollectiveType(),'choir');assert.equal(JSON.stringify(archive),before);
});
