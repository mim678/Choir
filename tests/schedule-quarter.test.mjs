import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,calendar,initial,today} from '../lib/domain.mjs';
import {repertoireMonth,repertoirePeriod} from '../lib/repertoire-calendar.mjs';
import {formatSongTitle} from '../lib/song-title-format.mjs';
const command=(s,payload)=>applyCommand(s,{id:crypto.randomUUID(),type:'schedule',payload},'owner');
test('Two rehearsal days, legacy schedule and future switch preserve recorded events/marks',()=>{
 const s=initial('Choir');s.schedules=[{from:'2026-01-01',weekday:4,time:'19:00'},{from:'2026-02-15',weekdays:[2,6],time:'18:00'}];
 s.events=[{id:'regular:2026-02-19',date:'2026-02-19',time:'19:00',kind:'rehearsal',title:'Спевка',status:'held'}];s.marks={'regular:2026-02-19':{m:['present',false,null]}};
 const before=structuredClone(s);const dates=calendar(s,'2026-02-01','2026-02-28').map(e=>e.date);
 assert.deepEqual(dates,['2026-02-05','2026-02-12','2026-02-17','2026-02-19','2026-02-21','2026-02-24','2026-02-28']);assert.deepEqual(s,before);
 const next=command(s,{from:today(),weekdays:[6,2],time:'19:00'});assert.deepEqual(next.schedules.at(-1).weekdays,[2,6]);assert.deepEqual(next.events,s.events);assert.deepEqual(next.marks,s.marks);
 const legacy=command(s,{from:today(),weekday:4,time:'19:00'});assert.deepEqual(legacy.schedules.at(-1).weekdays,[4]);
});
test('Schedule rejects empty, duplicate, invalid and more than two weekdays',()=>{
 for(const weekdays of [[],[2,2],[1,2,3],[-1],[7],[null],[''],[true],'2',[1.5]])assert.throws(()=>command(initial('Choir'),{from:today(),weekdays,time:'19:00'}));
});
test('Two-month period includes selectable Sundays without synthesizing meetings',()=>{
 const s=initial('Choir');s.schedules=[{from:'2026-01-01',weekdays:[2,6],time:'19:00'}];s.repertoire={meetings:[{id:'extra',date:'2026-11-23',kind:'rehearsal',items:[]}]};
 const result=repertoirePeriod(s,'2026-11');assert.deepEqual(result.months,['2026-11','2026-12']);assert.ok(result.dates.includes('2026-11-23'));
 const expected=[];for(let d=new Date('2026-11-01T12:00:00Z');d<=new Date('2026-12-31T12:00:00Z');d.setUTCDate(d.getUTCDate()+1)){const date=d.toISOString().slice(0,10);if([0,2,6].includes(d.getUTCDay())||date==='2026-11-23')expected.push(date)}
 assert.deepEqual(result.dates,expected);assert.equal(new Set(result.dates).size,result.dates.length);
 assert.equal(result.events.some(e=>new Date(e.date+'T12:00:00Z').getUTCDay()===0),false);
});
test('Sunday rehearsal appears once and leap day is retained',()=>{
 const s=initial('Choir');s.schedules=[{from:'2020-01-01',weekdays:[0,4],time:'19:00'}];const r=repertoirePeriod(s,'2028-01');assert.ok(r.dates.includes('2028-02-29')===false);
 s.schedules[0].weekdays=[0,2];assert.ok(repertoirePeriod(s,'2028-01').dates.includes('2028-02-29'));
 assert.equal(repertoirePeriod(initial('Choir'),'2028-02').dates.filter(d=>d.startsWith('2028-02')).length,4);
});
test('Repertoire dates exclude deleted archive links and concerts, retaining actual empty and cancelled meetings',()=>{
 const s=initial('Choir');
 s.schedules=[{from:'2026-11-01',weekday:4,time:'19:00'}];
 const event=(id,date,kind='rehearsal',status='planned')=>({id,date,kind,status,time:'19:00',title:id});
 s.events=[
  {...event('regular:2026-11-05','2026-11-05'),deleted:true},
  {...event('deleted-service','2026-11-08','service'),deleted:true},
  event('cancelled','2026-11-09','rehearsal','cancelled'),
  event('concert','2026-11-10','concert'),
  event('service','2026-11-15','service'),
  event('second-service','2026-11-15','service'),
 ];
 s.repertoire={meetings:[
  {id:'stale-regular',eventId:'regular:2026-11-05',date:'2026-11-05',kind:'rehearsal',items:[]},
  {id:'stale-service',eventId:'deleted-service',date:'2026-11-08',kind:'service',items:[]},
  {id:'archive',date:'2026-11-16',kind:'service',items:[]},
 ],imports:[]};
 const before=structuredClone(s),p=repertoirePeriod(s,'2026-11');
 assert.deepEqual(p.dates.filter(d=>d.startsWith('2026-11')),['2026-11-01','2026-11-08','2026-11-09','2026-11-12','2026-11-15','2026-11-16','2026-11-19','2026-11-22','2026-11-26','2026-11-29']);
 assert.equal(p.events.filter(e=>e.date==='2026-11-15').length,2);
 assert.equal(p.events.some(e=>e.date==='2026-11-08'||e.id==='concert'),false);
 assert.equal(p.events.find(e=>e.id==='cancelled').status,'cancelled');
 assert.deepEqual(s,before);
});
test('Each month has Sunday/Thursday columns ordered by its first matching day',()=>{
 const s=initial('Choir');s.schedules=[{from:'2020-01-01',weekday:4,time:'19:00'}];
 const p=repertoirePeriod(s,'2026-11');
 const columns=p.months.map(m=>repertoireMonth(s,m,p.dates));
 assert.deepEqual(columns.map(c=>c.weekdays),[[0,4],[4,0]]);
 assert.deepEqual(columns[0].rows.map(r=>r.dates),[
  ['2026-11-01','2026-11-05'],['2026-11-08','2026-11-12'],
  ['2026-11-15','2026-11-19'],['2026-11-22','2026-11-26'],['2026-11-29',null]
 ]);
 assert.deepEqual(columns.flatMap(c=>c.rows.flatMap(r=>r.dates.filter(Boolean))),p.dates);
});
test('Exceptional archive dates stay chronological without shifting weekday columns',()=>{
 const s=initial('Choir');s.schedules=[{from:'2026-11-21',weekday:4,time:'19:00'}];
 s.repertoire={meetings:['2026-10-01','2026-10-02','2026-10-03','2026-11-23'].map(date=>({id:date,date,kind:'rehearsal',items:[]}))};
 const before=structuredClone(s),p=repertoirePeriod(s,'2026-10');
 for(const month of p.months){
  const grid=repertoireMonth(s,month,p.dates);
  assert.equal(grid.weekdays.length,2);
  const flattened=[];
  for(const row of grid.rows){
   if(row.extra){flattened.push(row.extra);continue;}
   row.dates.forEach((date,index)=>{if(date){flattened.push(date);assert.equal(new Date(date+'T12:00:00Z').getUTCDay(),grid.weekdays[index]);}});
  }
  assert.deepEqual(flattened,p.dates.filter(d=>d.startsWith(month)));
 }
 assert.deepEqual(s,before);
});
test('Month columns support a second rehearsal day, schedule changes and leap years',()=>{
 const s=initial('Choir');s.schedules=[{from:'2020-01-01',weekdays:[0,2],time:'19:00'},{from:'2028-02-15',weekdays:[2,6],time:'19:00'}];
 const p=repertoirePeriod(s,'2028-02'),grid=repertoireMonth(s,'2028-02',p.dates);
 assert.deepEqual(grid.weekdays,[2,6,0]);
 assert.ok(grid.rows.some(r=>r.dates?.includes('2028-02-29')));
 const empty=repertoireMonth(initial('Choir'),'2026-11',repertoirePeriod(initial('Choir'),'2026-11').dates);
 assert.deepEqual(empty.weekdays,[0]);assert.equal(empty.rows.length,5);
});
test('Explicit volume references share one format without guessing or replacing different works',()=>{
 assert.equal(formatSongTitle('Лишь один приходил 2 том 107'),'Лишь Один приходил (т.2 №107)');
 assert.equal(formatSongTitle('Кто посеял Божье семя 3 том 226а'),'Кто посеял Божье семя (т.3 №226а)');
 assert.equal(formatSongTitle('Боже услышь нас 2 том 55'),'Боже услышь нас (т.2 №55)');
 for(const value of ['Боже, услышь нас','2 том','Он был презрен 4 выпуск','Отче наш (Д. Бортнянский) (т.2 №39)'])assert.equal(formatSongTitle(value),value);
 assert.equal(formatSongTitle('Научи меня Боже молиться 1 том 41'),'Научи меня Боже молиться (т.1 №41)');
});

test('Two-month period crosses year boundary without losing Sundays or mutating state',()=>{
 const s=initial('Choir'),before=structuredClone(s),p=repertoirePeriod(s,'2026-12');
 assert.deepEqual(p.months,['2026-12','2027-01']);
 assert.deepEqual(p.dates,['2026-12-06','2026-12-13','2026-12-20','2026-12-27','2027-01-03','2027-01-10','2027-01-17','2027-01-24','2027-01-31']);
 assert.deepEqual(p.events,[]);assert.deepEqual(s,before);
});
