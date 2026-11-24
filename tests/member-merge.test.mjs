import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeSequentialMembers} from '../lib/member-merge.mjs';
import {statistics,phase} from '../lib/domain.mjs';
const active=from=>({from,status:'active',level:'main',scope:'all',reason:''});
function state(){return {timezone:'UTC',members:[{id:'old',name:'Старая фамилия',voice:'Альт',history:[active('2022-01-01'),{...active('2025-01-01'),status:'paused',inferred:true}]},{id:'new',name:'Новая фамилия',voice:'Альт',history:[active('2025-01-01'),{...active('2026-07-01'),status:'paused',inferred:true}]},{id:'other',name:'Другая',voice:'Альт',history:[active('2022-01-01')]}],events:[{id:'a',date:'2024-01-01',time:'19:00',kind:'rehearsal',status:'held',source:'import'},{id:'b',date:'2025-01-01',time:'19:00',kind:'rehearsal',status:'held',source:'import'}],marks:{a:{old:['present',true,7],other:['absent',false,null]},b:{new:['absent',false,null]}},repertoire:{meetings:[]}}}
test('Sequential surname records merge without lost marks or false pause; preserve original history and other data',()=>{
 const before=state(),{state:s,summary}=mergeSequentialMembers(before,'old','new'),m=s.members.find(m=>m.id==='new');
 assert.equal(s.members.length,2);assert.equal(summary.total,2);assert.deepEqual(m.mergedSources,[before.members[0]]);
 assert.deepEqual(s.marks.a.new,['present',true,7]);assert.equal('old' in s.marks.a,false);assert.deepEqual(s.marks.a.other,before.marks.a.other);assert.deepEqual(s.events,before.events);assert.deepEqual(s.repertoire,before.repertoire);
 assert.equal(phase(m,'2025-01-02').status,'active');assert.equal(phase(m,'2026-08-01').status,'paused');
 const r=statistics(s,'2022-01-01','2026-12-31').rows.find(r=>r.id==='new');assert.equal(r.present,1);assert.equal(r.absent,1);assert.equal(r.late,1);assert.equal(r.minutes,7);assert.equal(before.members.length,3);
});
test('Merge rejects overlaps, manual history conflicts, wrong periods or voices without mutating input',()=>{
 for(const change of [s=>s.marks.a.new=['absent',false,null],s=>s.members[0].history[1].inferred=false,s=>s.events[0].date='2026-01-01',s=>s.members[0].voice='Сопрано']){const s=state();change(s);const copy=structuredClone(s);assert.throws(()=>mergeSequentialMembers(s,'old','new'));assert.deepEqual(s,copy)}
 assert.throws(()=>mergeSequentialMembers(state(),'old','old'));
});
