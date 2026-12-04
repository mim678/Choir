import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {tr,setLanguage,getLanguage,deviceLanguage,translated,messages,voiceLabel,withCollectiveType,canonicalVoice} from '../lib/i18n.mjs';
import {initializeLanguages,accountLanguage,requestLanguage,saveLanguage,inLanguage} from '../standalone/languages.mjs';
import fs from 'node:fs';
import ts from 'typescript';

test('existing accounts retain Russian without touching their rows; preferences belong to the account',()=>{
 const db=new DatabaseSync(':memory:');db.exec("PRAGMA foreign_keys=ON; CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT);INSERT INTO accounts VALUES('old','existing@example.test'),('other','other@example.test');");
 const before=db.prepare('SELECT * FROM accounts').all();initializeLanguages(db);initializeLanguages(db);
 assert.equal(accountLanguage(db,'old'),'ru');assert.equal(db.prepare('SELECT count(*) n FROM account_preferences').get().n,0);
 assert.equal(requestLanguage({headers:{'accept-language':'en-US,en;q=0.9'}},db,()=>({userId:'old'})),'ru');
 saveLanguage(db,'other','de');assert.equal(accountLanguage(db,'old'),'ru');assert.equal(accountLanguage(db,'other'),'de');
 assert.deepEqual(db.prepare('SELECT * FROM accounts').all(),before);db.close();
});
test('only a primary English system language opts new users into English; explicit choice wins',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE accounts(id TEXT PRIMARY KEY)');initializeLanguages(db);
 for(const [header,expected]of [['en-US,en;q=0.9','en'],['en-GB','en'],['en','en'],['ru-RU,en;q=0.8','ru'],['de-DE','ru'],['','ru']])assert.equal(requestLanguage({headers:{'accept-language':header}},db,()=>null),expected);
 assert.equal(requestLanguage({headers:{'accept-language':'en-US',cookie:'choir_language=de'}},db,()=>null),'de');
 assert.equal(requestLanguage({headers:{'accept-language':'en-US',cookie:'choir_language=invalid'}},db,()=>null),'en');
 assert.equal(deviceLanguage(['en-AU','ru']),'en');assert.equal(deviceLanguage(['ru','en']),'ru');assert.equal(deviceLanguage(['de-DE']),'ru');db.close();
});
test('concurrent server requests have independent languages and fixed copy changes without translating user data',async()=>{
 await Promise.all(['ru','en','de'].map(lang=>inLanguage(lang,async()=>{await new Promise(r=>setTimeout(r,lang==='de'?2:10));assert.equal(getLanguage(),lang);assert.equal(tr('Настройки'),lang==='ru'?'Настройки':lang==='en'?'Settings':'Einstellungen');})));
 inLanguage('de',()=>{assert.equal(tr('Служение {0}',[3]),'Gottesdienst 3');assert.equal(voiceLabel('Сопрано'),'Sopran');assert.equal(voiceLabel('Моя партия'),'Моя партия');const config=translated({label:'Настройки'});assert.equal(config.label,'Einstellungen');});
 const userData={name:'Настройки',song:'Спевка'};inLanguage('en',()=>assert.deepEqual(userData,{name:'Настройки',song:'Спевка'}));
});
test('catalog entries have both languages and preserve every interpolation slot',()=>{
 const slots=s=>[...s.matchAll(/\{(\d+)\}/g)].map(m=>m[1]).sort();
 for(const [key,value]of Object.entries(messages))for(const lang of ['en','de']){assert.ok(value[lang],`${lang}: ${key}`);assert.deepEqual(slots(value[lang]),slots(key),`${lang}: ${key}`);}
});
test('group dictionaries keep all parameters and localize fixed text without changing subgroup names',()=>{
 const groups={children:['children','Занятие','Lesson','Gruppenstunde'],youth:['youth','Молодёжное собрание','Youth meeting','Jugendtreffen'],other:['other-group','Встреча','Meeting','Treffen']};
 const languageOrder=['ru','en','de'];
 const slots=text=>[...text.matchAll(/\{(\d+)\}/g)].map(match=>match[1]).sort();
 for(const [type,[file,...labels]] of Object.entries(groups)){
  const entries=JSON.parse(fs.readFileSync('lib/locales/'+file+'.json','utf8'));
  withCollectiveType(type,()=>{
   for(const [i,language] of languageOrder.entries()){
    assert.equal(tr('Спевка',[],language),labels[i]);
    for(const [key,value] of Object.entries(entries)){
     assert.ok(messages[key],key);
     assert.ok(value[language]?.trim(),key);
     assert.deepEqual(slots(value[language]),slots(key),key);
     assert.equal(tr(key,[],language),value[language],key);
    }
    inLanguage(language,()=>{
     assert.equal(canonicalVoice('Alto'),'Alto');
     assert.equal(voiceLabel('Альт'),'Альт');
    });
   }
  });
 }
});

test('every explicit translation call and fixed UI configuration is covered',()=>{
 const files=['app','lib','standalone'].flatMap(dir=>fs.readdirSync(dir).filter(f=>/\.(tsx?|mjs)$/.test(f)).map(f=>dir+'/'+f));
 const missing=new Set();
 for(const file of files){if(file==='lib/i18n.mjs')continue;const raw=fs.readFileSync(file,'utf8'),source=ts.createSourceFile(file,raw,ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.JS);
  function copy(n){if(ts.isStringLiteral(n)&&/[А-Яа-яЁё]/.test(n.text)&&!messages[n.text.trim()])missing.add(n.text.trim());ts.forEachChild(n,copy);}
  function walk(n){if(ts.isCallExpression(n)&&n.expression.getText(source)==='tr'&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0]))copy(n.arguments[0]);if(ts.isCallExpression(n)&&n.expression.getText(source)==='translated')copy(n.arguments[0]);ts.forEachChild(n,walk);}walk(source);
 }
 assert.deepEqual([...missing],[]);
});

test('new import explanations follow the account language without translating source data',async()=>{
 const {buildImportPrompt}=await import('../standalone/import-agent.mjs');
 const {applyTablePlan}=await import('../lib/table-import.mjs');
 const {initial}=await import('../lib/domain.mjs');
 const original=initial('Название владельца');
 for(const language of ['en','de']){
  const prompt=buildImportPrompt({language,categories:['members'],files:[],messages:[]});assert.match(prompt,language==='en'?/на английском языке/:/на немецком языке/);assert.match(prompt,/Имена, названия песен и исходные данные не переводи/);
  const result=applyTablePlan(original,{summary:'',members:[],attendance:[],repertoire:[],singing:[],questions:[]},{categories:['members'],files:[],actor:'test',jobId:'test',language});
  assert.equal(result.state.name,original.name);assert.doesNotMatch(result.report,/[А-Яа-яЁё]/);
 }
});

test('all six PDF reports render in English and German and leave the archive unchanged',async()=>{
 const {sample}=await import('./archive-fixture.mjs'),{exportArchive}=await import('../lib/archive-data.mjs'),{permissionsAt}=await import('../lib/permissions.mjs'),{createArchivePdf,attendanceCell}=await import('../lib/archive-pdf.mjs');
 const state=sample(5,12);state.name='Example choir';state.members.forEach((m,i)=>{m.name='Member '+(i+1);m.history.forEach(h=>h.reason='Confirmed start');});state.events.forEach(e=>{e.title='Rehearsal';e.reason='';});state.repertoire.meetings.forEach(m=>{m.notes='Example note';m.items.forEach((song,i)=>{song.title='Example song '+i;song.conductedBy='Anna Example';song.rehearsedBy='Thomas Example';});});state.repertoire.titles=['Example song'];state.singing={regents:['Anna Example'],pianists:['Maria Example'],days:[{id:'singing',date:'2026-01-01',regent:'Anna Example',pianist:'Maria Example',items:[{id:'song',value:'Example hymn'}]}]};
 const archive=exportArchive(state,{access:permissionsAt('edit'),owner:true,from:'2026-01-01',to:'2026-12-31',exportedAt:'2026-11-24T12:00:00Z'}),before=JSON.stringify(archive);
 const fonts=Object.fromEntries([['normal','Regular'],['bold','Bold']].map(([key,file])=>[key,fs.readFileSync('public/fonts/ArchiveSans-'+file+'.ttf').toString('base64')]));fs.mkdirSync('outputs/languages-pdf-1774',{recursive:true});
 for(const language of ['en','de'])inLanguage(language,()=>{
  assert.equal(attendanceCell(archive,archive.members[0],archive.events[0]),language==='en'?'A':'F');
  for(const kind of ['attendance','repertoire','singing','members','statistics','settings']){const pdf=createArchivePdf(archive,kind,fonts,{details:true});assert.ok(pdf.getNumberOfPages()>0);fs.writeFileSync(`outputs/languages-pdf-1774/${language}-${kind}.pdf`,Buffer.from(pdf.output('arraybuffer')));assert.equal(JSON.stringify(archive),before);}
 });
});

test('translated voice suggestions keep canonical data and filters; custom voices are untouched',async()=>{
 const {canonicalVoice,voiceLabel}=await import('../lib/i18n.mjs');
 for(const language of ['en','de'])inLanguage(language,()=>{for(const voice of ['Сопрано','Альт','Тенор','Бас'])assert.equal(canonicalVoice(voiceLabel(voice)),voice);assert.equal(canonicalVoice('Solo ensemble'),'Solo ensemble');});
});
