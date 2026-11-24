import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,statistics,phase} from '../lib/domain.mjs';
import {planMembershipHistory} from '../lib/membership-history.mjs';
function fixture(){
 const s=initial('Хор');
 s.members=['a','b'].map(id=>({id,name:id,history:[{from:'2025-01-01',status:'active',level:'main',reason:'Начало известных отметок из таблицы; дату вступления нужно проверить'}]}));
 s.events=Array.from({length:14},(_,i)=>({id:'e'+i,date:new Date(Date.UTC(2025,0,1+i*7)).toISOString().slice(0,10),time:'19:00',kind:'rehearsal',source:'import',status:'held'}));
 s.marks=Object.fromEntries(s.events.map((e,i)=>[e.id,{b:['present',false,null],...(i===0||i===13?{a:['present',false,null]}:{})}]));
 return s;
}
const plan=s=>planMembershipHistory(s,{asOf:'2025-06-01'});
test('Длинная пустота — пауза с возвращением; отметки и проценты сохранены',()=>{
 const s=fixture(),before=structuredClone(s),p=plan(s);assert.equal(p.changes.length,1);assert.equal(p.changes[0].pauses.length,1);
 const c=p.changes[0];assert.equal(c.pauses[0].from,s.events[1].date);assert.equal(c.pauses[0].to,s.events[13].date);
 assert.deepEqual(s,before);s.members[0].history=c.after;
 assert.equal(phase(s.members[0],s.events[5].date).status,'paused');assert.equal(phase(s.members[0],s.events[13].date).status,'active');
 const r=statistics(s,'2025-01-01','2025-06-01'),old=statistics(before,'2025-01-01','2025-06-01');assert.equal(r.present,old.present);assert.equal(r.percent,old.percent);assert.equal(r.unknown,0);assert.equal(plan(s).changes.length,0);
});
test('Конечная пустота ставит на паузу; ручной уход не отменяется',()=>{
 const s=fixture();delete s.marks.e13.a;let p=plan(s);assert.equal(p.changes[0].currentAfter,'paused');assert.equal(p.changes[0].pauses[0].to,null);
 const manual={from:'2025-05-01',status:'left',level:'trial',reason:'Ручной уход'};s.members[0].history.push(manual);p=plan(s);assert.equal(p.changes[0].currentAfter,'left');assert.deepEqual(p.changes[0].after.at(-1),manual);
});
test('Пропуски с отметками, короткие перерывы, общие каникулы не являются паузой',()=>{
 const s=fixture();for(let i=1;i<13;i++)s.marks['e'+i].a=['absent',false,null];assert.equal(plan(s).changes.length,0);
 const short=fixture();short.events=short.events.slice(0,6);assert.equal(plan(short).changes.length,0);
 const holiday=fixture();for(let i=1;i<13;i++)holiday.marks['e'+i]={};assert.equal(plan(holiday).changes.length,0);
});
test('Новичок начинается с первой отметки; до вступления нет паузы',()=>{
 const s=fixture();delete s.marks.e0.a;s.members[0].history[0].from=s.events[13].date;const p=plan(s);assert.equal(p.joined.length,1);assert.equal(p.joined[0].alreadyCorrect,true);assert.equal(p.changes.length,0);
});
test('Ручная история, отсутствие подтверждённого посещения и иные события защищены',()=>{
 const s=fixture();s.members[0].history.push({from:s.events[5].date,status:'active',level:'trial'});assert.equal(plan(s).changes.length,0);
 const absent=fixture();absent.marks.e0.a[0]='absent';assert.equal(plan(absent).changes.length,0);
 const extra=fixture();extra.events.push({id:'concert',date:'2025-02-02',time:'19:00',kind:'concert',status:'held'});extra.marks.concert={a:['present',false,null]};assert.equal(plan(extra).changes.length,0);
});
test('Несколько событий дня не завышают число спевок для порога',()=>{
 const s=fixture();s.events=s.events.slice(0,4);for(let i=0;i<10;i++){s.events.push({...s.events[3],id:'dup'+i});s.marks['dup'+i]={b:['present',false,null]};}assert.equal(plan(s).changes.length,0);
});
