import test from 'node:test';
import assert from 'node:assert/strict';
import {repertoireQuarter,repertoireLines} from '../lib/archive-repertoire-pdf.mjs';
const song=(title,who='Дирижёр Второй')=>({title,conductedBy:who});
const meeting=(date,kind='service')=>({date,kind,items:[song('Песня')],notes:''});
test('Quarter follows the source Sunday/Thursday week alignment including a leading blank Sunday',()=>{
 const model=repertoireQuarter([meeting('2026-01-01','rehearsal'),meeting('2026-01-04'),meeting('2026-02-01'),meeting('2026-02-05','rehearsal'),meeting('2026-03-29')],2026,0);
 assert.equal(model.columns.length,6);assert.equal(model.columns[0].heading,'Воскресенье');assert.equal(model.columns[1].heading,'Четверг');assert.equal(model.columns[0].weeks[0],undefined);assert.equal(model.columns[0].weeks[1][0].date,'2026-01-04');assert.equal(model.columns[1].weeks[0][0].date,'2026-01-01');assert.equal(model.columns[2].weeks[0][0].date,'2026-02-01');assert.equal(model.weeks,5);
});
test('Preserves source blank lines and notes between songs without printing stale source text',()=>{
 const m={...meeting('2026-01-04'),items:[song('Первая'),song('Вторая')],notes:'Примечание',source:{dateCell:'A11',rows:[{cell:'B11',text:'Первая ( Дирижёр Второй )'},{cell:'A13',text:'Примечание'},{cell:'A15',text:'Вторая (Дирижёр Второй)'}]}};
 assert.deepEqual(repertoireLines(m),['Первая (Дирижёр Второй)','','Примечание','','Вторая (Дирижёр Второй)']);
 m.items[0].title='Новая';assert.deepEqual(repertoireLines(m),['Новая (Дирижёр Второй)','Вторая (Дирижёр Второй)','Примечание']);
 m.items.reverse();assert.deepEqual(repertoireLines(m),['Вторая (Дирижёр Второй)','Новая (Дирижёр Второй)','Примечание']);
});
test('Multiple same-date meetings, sixth calendar week and quarter boundaries retain all records',()=>{
 const first=meeting('2026-08-31','rehearsal'),second={...first,time:'20:00'},other=meeting('2026-10-01');
 const m=repertoireQuarter([first,second,other],2026,2);assert.equal(m.weeks,6);assert.deepEqual(m.columns[3].weeks[5],[first,second]);assert.equal(m.columns.flatMap(c=>c.weeks.flat()).filter(Boolean).length,2);
});
test('Cancellation and nonparticipation remain explicit without duplicate boilerplate',()=>{
 assert.deepEqual(repertoireLines({...meeting('2026-01-01'),items:[],event:{status:'cancelled'}}),['Отменено']);
 assert.deepEqual(repertoireLines({...meeting('2026-01-01'),items:[],participation:'no'}),['Хор не пел']);
 assert.deepEqual(repertoireLines({...meeting('2026-01-01'),items:[],event:{status:'cancelled',reason:'Спевки не было'}}),['Спевки не было']);
 assert.deepEqual(repertoireLines({...meeting('2026-01-01'),participation:'no',notes:'Праздник'}),['Песня (Дирижёр Второй)','Праздник','Хор не пел']);
});

test('Malformed imported coordinates cannot allocate unbounded blank rows',()=>{const m={...meeting('2026-01-01'),source:{dateCell:'A1',rows:[{cell:'B999999999999',text:'Песня (Дирижёр Второй)'}]}};assert.deepEqual(repertoireLines(m),['Песня (Дирижёр Второй)'])});
