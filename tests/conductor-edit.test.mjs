import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,validateImport} from '../lib/domain.mjs';
import {conductorNames,repertoireStatistics} from '../lib/repertoire-statistics.mjs';
const command=(s,type,payload)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'editor',false);
function archive(){const s=initial('Хор');s.repertoire={meetings:[{id:'m',date:'2026-01-01',kind:'service',participation:'yes',version:3,items:[{id:'i',title:'Песня',rehearsedBy:'Дирижёр Полный; Дирижёр Второй',conductedBy:'Дирижёр Первый / Дирижёр Пятый'}]}],imports:[]};return s;}
test('Delete survives history/reload, preserves historical credits, supports re-adding',()=>{
 const before=archive(),s=command(before,'conductorDelete',{before:'Дирижёр Первый'});
 assert.ok(!conductorNames(JSON.parse(JSON.stringify(s))).includes('Дирижёр Первый'));assert.deepEqual(s.repertoire,before.repertoire);
 assert.equal(repertoireStatistics(s,'2026','2026-11-22').conductors.find(c=>c.name==='Дирижёр Первый').service,1);
 const added=command(s,'conductorAdd',{name:'Дирижёр Первый'});assert.ok(conductorNames(added).includes('Дирижёр Первый'));assert.deepEqual(added.removedConductors,[]);
});
test('Rename updates only matching whole names in both roles and invalidates stale repertoire drafts',()=>{
 const before=archive(),s=command(before,'conductorEdit',{before:'Дирижёр Первый',name:'Дирижёр Полный Иванов'}),m=s.repertoire.meetings[0];
 assert.equal(m.items[0].rehearsedBy,'Дирижёр Полный; Дирижёр Второй');assert.equal(m.items[0].conductedBy,'Дирижёр Полный Иванов, Дирижёр Пятый');assert.equal(m.version,4);
 assert.ok(!conductorNames(s).includes('Дирижёр Первый'));assert.ok(conductorNames(s).includes('Дирижёр Полный Иванов'));assert.equal(before.repertoire.meetings[0].version,3);
 assert.equal(repertoireStatistics(s,'2026','2026-11-22').conductors.some(c=>c.name==='Дирижёр Первый'),false);
 assert.throws(()=>command(s,'repertoireSave',{meeting:before.repertoire.meetings[0],beforeVersion:3}),e=>e.status===409);
});
test('Conductor mutations reject duplicates/invalid/stale names and retain removed list in export/import',()=>{
 const s=archive();for(const name of ['','Дирижёр Пятый','  Дирижёр Пятый  ','Иван, Пётр'])assert.throws(()=>command(s,'conductorEdit',{before:'Дирижёр Первый',name}));
 const deleted=command(s,'conductorDelete',{before:'Дирижёр Первый'});assert.throws(()=>command(deleted,'conductorEdit',{before:'Дирижёр Первый',name:'Новое'}),e=>e.status===409);
 const imported=validateImport({format:'choir-import-v1',members:[],events:[],marks:{},conductors:deleted.conductors,removedConductors:deleted.removedConductors});
 assert.deepEqual(imported.removedConductors,['Дирижёр Первый']);assert.ok(!conductorNames(imported).includes('Дирижёр Первый'));
 assert.ok(conductorNames(command(s,'conductorAdd',{name:'  Павел   Иванов  '})).includes('Павел Иванов'));
 assert.ok(conductorNames(command(s,'conductorEdit',{before:'Дирижёр Пятый',name:'ДИРИЖЁР ПЯТЫЙ'})).includes('ДИРИЖЁР ПЯТЫЙ'));
 assert.throws(()=>command(s,'conductorEdit',{before:'Дирижёр Первый',name:'Я'.repeat(200)}),/200 символов/);
});
