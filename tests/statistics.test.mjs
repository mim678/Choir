import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,statistics,publicReport} from '../lib/domain.mjs';
function fixture(){
 const s=initial('Хор');
 s.members=['А','Б','В','Г','Д'].map((name,i)=>({id:'m'+i,name,voice:'Партия',history:[{from:i===4?'2025-03-01':'2025-01-01',status:'active',level:i===3?'trial':'main',reason:'PRIVATE REASON'}]}));
 s.events=[{id:'new',date:'2025-02-01',time:'19:00',title:'Спевка',kind:'rehearsal',status:'held',source:'extra'},{id:'old',date:'2025-01-01',time:'19:00',title:'История',kind:'rehearsal',status:'held',source:'import'},{id:'cancel',date:'2025-02-08',time:'19:00',title:'Отмена',kind:'rehearsal',status:'cancelled',reason:'PRIVATE CANCELLATION'},{id:'planned',date:'2025-02-15',time:'19:00',title:'Не завершена',kind:'rehearsal',status:'planned'}];
 s.marks={new:{m0:['present',true,7],m1:['absent',false,null],m2:['excused',false,null]},old:{m0:['absent',false,null],m1:['present',false,null]},cancel:{m0:['absent',false,null]}};
 return s;
}
const report=s=>statistics(s,'2025-01-01','2025-12-31');
test('Даты отсортированы; отмены видны, незавершённые не создают пропуски',()=>{
 const s=fixture(),before=structuredClone(s),r=report(s);
 assert.deepEqual(r.events.map(e=>e.id),['cancel','new','old']);assert.equal(r.held,2);assert.equal(r.cancelled,1);assert.equal(r.present,2);assert.equal(r.absent,2);assert.equal(r.percent,50);assert.equal(r.averagePresent,1);assert.deepEqual(s,before);
 assert.deepEqual(r.rows[0].attendance.map(c=>c.status),['cancelled','present','absent']);assert.equal(r.rows[0].attendance[1].late,true);assert.equal(r.rows[0].attendance[1].minutes,7);
});
test('Всего для архива — отмеченный состав; для новых дат — ожидаемый, неизвестные отдельно',()=>{
 const r=report(fixture()),live=r.events[1],old=r.events[2];
 assert.deepEqual([live.present,live.absent,live.excused,live.unknown,live.total],[1,1,1,1,4]);
 assert.deepEqual([old.present,old.absent,old.unknown,old.total,old.expectedTotal],[1,1,2,2,4]);
 assert.equal(r.rows.length,4);assert.equal(r.rows.some(r=>r.id==='m4'),false);
 for(const key of ['present','absent','excused','unknown','late','minutes'])assert.equal(r[key],r.events.reduce((a,e)=>a+e[key],0));
});
test('Разные встречи одной даты не сливаются, пробный состав и пауза исключаются по дате',()=>{
 const s=fixture();s.events[0].kind='concert';s.events.push({...s.events[0],id:'same-day',time:'20:00',kind:'rehearsal'});s.members[2].history.push({from:'2025-02-01',status:'paused',level:'main'});
 const r=report(s);assert.equal(r.events.filter(e=>e.date==='2025-02-01').length,2);
 const concert=r.events.findIndex(e=>e.id==='new');assert.equal(r.rows[3].attendance[concert].status,'excluded');assert.equal(r.rows[2].attendance[concert].status,'excluded');assert.equal(r.events[concert].total,2);assert.equal(s.marks.new.m2[0],'excused');
});
test('Фильтр дат включительный; пустой период без NaN; неправильные даты отклоняются',()=>{
 const s=fixture(),r=statistics(s,'2025-02-01','2025-02-01');assert.equal(r.events.length,1);assert.equal(r.present,1);assert.equal(r.absent,1);
 const empty=statistics(s,'2024-01-01','2024-12-31');assert.deepEqual(empty.rows,[]);assert.deepEqual(empty.events,[]);assert.equal(empty.percent,null);assert.equal(empty.averagePresent,null);
 assert.throws(()=>statistics(s,'2025-03-01','2025-02-01'));assert.throws(()=>statistics(s,'2025-02-30','2025-03-01'));
});
test('Публичный отчёт без имён не раскрывает людей и заметки; с именами содержит только показатели',()=>{
 const s=fixture();s.invite='PRIVATE INVITE';s.editors=['PRIVATE EDITOR'];
 const hidden=publicReport(s,'2025-01-01','2025-12-31');assert.deepEqual(hidden.stats.rows,[]);assert.equal(hidden.stats.events[1].present,1);
 for(const secret of ['PRIVATE','m0','m1',s.share.token,'"id":"new"','"name":"А"'])assert.equal(JSON.stringify(hidden).includes(secret),false,secret);
 s.share.names=true;const named=publicReport(s,'2025-01-01','2025-12-31');assert.equal(named.stats.rows.length,4);assert.equal(named.stats.rows[0].name,'А');assert.equal(named.stats.rows[0].id,undefined);assert.equal(named.stats.rows[0].history,undefined);assert.equal(named.stats.rows[0].attendance[1].status,'present');assert.equal(JSON.stringify(named).includes('PRIVATE'),false);
});

test('Matrix hides currently departed members without counted marks, preserving totals and other views',()=>{
 const s=fixture();s.share.names=true;
 s.members[0].history.push({from:'2025-03-01',status:'left',level:'main'});
 s.members[3].history.push({from:'2025-03-01',status:'left',level:'trial'});
 s.members[4].history.push({from:'2025-04-01',status:'paused',level:'main'});
 const r=report(s),marked=r.rows.find(r=>r.id==='m0'),blank=r.rows.find(r=>r.id==='m3');
 assert.equal(marked.hideFromTable,false);assert.equal(blank.hideFromTable,true);
 assert.ok(blank.unknown>0);assert.equal(r.rows.find(r=>r.id==='m4').hideFromTable,false);
 for(const key of ['present','absent','excused','unknown','late','minutes'])assert.equal(r[key],r.events.reduce((a,e)=>a+e[key],0));
 const publicRows=publicReport(s,'2025-01-01','2025-12-31').stats.rows;
 assert.equal(publicRows.find(r=>r.name==='Г').hideFromTable,true);
 // A departure in a later year still removes an entirely empty row in an earlier year.
 s.members[3].history.at(-1).from='2026-01-01';assert.equal(report(s).rows.find(r=>r.id==='m3').hideFromTable,true);
 // Each selected period is independent; old marks cannot keep an empty later year visible.
 assert.equal(statistics(s,'2026-01-01','2026-12-31').rows.find(r=>r.id==='m0').hideFromTable,true);
 s.members[3].history.push({from:'2026-02-01',status:'active',level:'trial'});
 assert.equal(report(s).rows.find(r=>r.id==='m3').hideFromTable,false);
 s.members[3].history.push({from:'2099-01-01',status:'left',level:'trial'});
 assert.equal(report(s).rows.find(r=>r.id==='m3').hideFromTable,false);
 // Cancelled and excluded archived marks do not produce visible attendance.
 s.members[3].history=s.members[3].history.slice(0,1).concat({from:'2025-01-01',status:'left',level:'trial'});
 s.marks.new.m3=['present',false,null];s.marks.cancel.m3=['present',false,null];
 assert.equal(report(s).rows.find(r=>r.id==='m3').hideFromTable,true);
});
