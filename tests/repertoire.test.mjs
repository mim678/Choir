import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,statistics,publicReport,validateImport} from '../lib/domain.mjs';
const cmd=(s,type,payload,owner=true)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'user',owner);
const meeting=(id='one',kind='service')=>({id,date:'2024-02-29',kind,label:'Утро',participation:'yes',notes:'Примечание',items:[{id:'song',title:'Песня',rehearsedBy:'Дирижёр Первый, Дирижёр Второй',conductedBy:'Дирижёр Третий'}]});
const bundle=(m=meeting())=>({format:'choir-repertoire-v1',sourceId:'sheet',meetings:[m]});
test('Repertoire creates a shared planned event without changing marks or public attendance totals',()=>{const s=initial('Хор'),before=publicReport(s,'2024-01-01','2024-12-31');const next=cmd(s,'repertoireSave',{meeting:meeting()});assert.equal(next.events.length,1);assert.equal(next.events[0].status,'planned');assert.deepEqual(next.marks,s.marks);assert.deepEqual(publicReport(next,'2024-01-01','2024-12-31').stats,before.stats);assert.equal(next.repertoire.meetings[0].version,1);assert.equal(s.repertoire,undefined)});
test('Multiple meetings on one date retain distinct repertoire and conductor roles',()=>{let s=cmd(initial('Хор'),'repertoireSave',{meeting:meeting()});s=cmd(s,'repertoireSave',{meeting:meeting('two','rehearsal')});assert.equal(s.repertoire.meetings.length,2);assert.equal(s.repertoire.meetings[0].items[0].rehearsedBy,'Дирижёр Первый, Дирижёр Второй');assert.equal(s.repertoire.meetings[1].items[0].conductedBy,'Дирижёр Третий')});
test('Stale edits and deletes conflict after a retry, unrelated changes are safe',()=>{let s=cmd(initial('Хор'),'repertoireSave',{meeting:meeting()});s=cmd(s,'member',{name:'Участник',from:'2024-01-01'});s=cmd(s,'repertoireSave',{meeting:{...meeting(),notes:'Новое'},beforeVersion:1});for(const type of ['repertoireSave','repertoireDelete'])assert.throws(()=>cmd(s,type,{meeting:meeting(),meetingId:'one',beforeVersion:1}),e=>e.status===409);assert.equal(s.repertoire.meetings[0].notes,'Новое');s=cmd(s,'repertoireDelete',{meetingId:'one',beforeVersion:2});assert.equal(s.repertoire.meetings.length,0)});
test('Command idempotency prevents duplicates',()=>{const command={id:'same',type:'repertoireSave',payload:{meeting:meeting()}};const s=applyCommand(initial('Хор'),command,'user');assert.deepEqual(applyCommand(s,command,'user'),s)});
test('Only owner imports, helpers can edit; import is additive and cannot repeat',()=>{let s=cmd(initial('Хор'),'repertoireSave',{meeting:meeting('manual')},false);assert.throws(()=>cmd(s,'repertoireImport',{data:bundle()},false),e=>e.status===403);s=cmd(s,'repertoireImport',{data:bundle()});assert.equal(s.repertoire.meetings.length,2);assert.throws(()=>cmd(s,'repertoireImport',{data:bundle()}));assert.equal(s.repertoire.meetings[0].id,'manual')});
test('Source text and warnings survive editing and archive roundtrip',()=>{const m={...meeting(),source:{sheet:'2024',sheetId:42,dateCell:'C3',rows:[{cell:'D3',text:'  Песня (Дирижёр Третий)\t'}],warnings:['Исходное число']}};let s=cmd(initial('Хор'),'repertoireImport',{data:bundle(m)});s=cmd(s,'repertoireSave',{meeting:{...meeting(),source:{rows:[]}},beforeVersion:1});assert.deepEqual(s.repertoire.meetings[0].source,m.source);const archive=validateImport({format:'choir-import-v1',members:[],events:[],marks:{},repertoire:s.repertoire});assert.deepEqual(archive.repertoire.meetings[0].source,m.source);assert.deepEqual(archive.repertoire.imports,['sheet'])});
test('Dates, types, duplicate item IDs and oversized names are validated atomically',()=>{for(const patch of [{date:'2024-02-30'},{kind:'bogus'},{participation:'perhaps'},{items:[meeting().items[0],meeting().items[0]]},{items:[{...meeting().items[0],title:''}]},{label:'x'.repeat(121)}]){const s=initial('Хор');assert.throws(()=>cmd(s,'repertoireSave',{meeting:{...meeting(),...patch}}));assert.equal(s.repertoire,undefined)}});
test('Malformed import and duplicate imported meetings fail without partial changes',()=>{for(const data of [{...bundle(),meetings:[meeting(),meeting()]},{...bundle(),meetings:[{...meeting(),source:{}}]}])assert.throws(()=>cmd(initial('Хор'),'repertoireImport',{data}));});
test('Full archive import cannot overwrite a choir containing only repertoire',()=>{const s=cmd(initial('Хор'),'repertoireSave',{meeting:meeting()});assert.throws(()=>cmd(s,'import',{data:{format:'choir-import-v1',members:[],events:[],marks:{},repertoire:{meetings:[],imports:[]}}}));assert.equal(s.repertoire.meetings.length,1)});

test('Saved titles survive renaming, deletion and archive export/import',()=>{
 let s=cmd(initial('Хор'),'repertoireSave',{meeting:meeting()});
 s=cmd(s,'repertoireSave',{meeting:{...meeting(),items:[{...meeting().items[0],title:'Другая песня'}]},beforeVersion:1});
 s=cmd(s,'repertoireDelete',{meetingId:'one',beforeVersion:2});
 assert.deepEqual(s.repertoire.titles,['Другая песня','Песня']);
 const data=validateImport({format:'choir-import-v1',members:[],events:[],marks:{},repertoire:s.repertoire});
 assert.deepEqual(cmd(initial('Второй хор'),'import',{data:{format:'choir-import-v1',...data}}).repertoire.titles,s.repertoire.titles);
});
test('Legacy/imported titles seed suggestions and names are deduplicated without changing pieces',()=>{
 const m=meeting();m.items.push({...m.items[0],id:'other',title:'  ПЕСНЯ  '});
 const s=cmd(initial('Хор'),'repertoireImport',{data:bundle(m)});
 assert.deepEqual(s.repertoire.titles,['Песня']);assert.equal(s.repertoire.meetings[0].items.length,2);
 const legacy={...s,repertoire:{meetings:s.repertoire.meetings,imports:[]}};
 assert.deepEqual(cmd(legacy,'repertoireDelete',{meetingId:'one',beforeVersion:1}).repertoire.titles,['Песня']);
});
test('Archived title dictionary is validated and cannot inject non-strings',()=>{
 for(const titles of [42,'bad',[null],[''],['x'.repeat(501)],Array(10001).fill('Песня')])assert.throws(()=>validateImport({format:'choir-import-v1',members:[],events:[],marks:{},repertoire:{meetings:[],imports:[],titles}}));
});
