import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,statistics,publicReport} from '../lib/domain.mjs';
import {choirAnalytics,comparisonPeriod} from '../lib/choir-analytics.mjs';
function fixture(){
 const s=initial('Хор');s.lateEnabled=true;
 s.members=[{id:'secret-a',name:'Анна',voice:'Сопрано',history:[{from:'2024-01-01',status:'active',level:'main',reason:'PRIVATE'}]},{id:'secret-b',name:'Борис',voice:'Бас',history:[{from:'2024-01-01',status:'active',level:'main'}]}];
 s.events=[['a','2025-01-01','held'],['b','2025-01-02','held'],['c','2025-01-03','held'],['d','2025-01-04','cancelled'],['old','2024-01-02','held'],['plan','2025-01-06','planned']].map(([id,date,status])=>({id,date,status,time:'19:00',kind:'rehearsal',source:'extra',title:'Спевка'}));
 s.marks={a:{'secret-a':['present',true,10],'secret-b':['absent',false,null]},b:{'secret-a':['present',true,null],'secret-b':['present',false,null]},c:{'secret-a':['present',true,0]},d:{'secret-a':['present',true,90]},old:{'secret-a':['present',true,20],'secret-b':['present',true,5]},plan:{'secret-a':['present',true,90]}};
 const m=(id,date,kind,titles,extra={})=>({id,date,kind,participation:'yes',items:titles.map((title,i)=>({id:'i'+i,title})),...extra});
 s.repertoire={meetings:[m('r1','2025-01-03','service',['Песня А','Песня А','Песня Б']),m('r2','2025-02-02','service',['Песня А']),m('r3','2025-02-03','rehearsal',['Песня А']),m('no','2025-01-04','service',['Не участвует'],{participation:'no'}),m('cancelled','2025-01-04','rehearsal',['Отмена'],{eventId:'d'}),m('future','2027-01-01','service',['Будущее']),m('deleted','2025-01-05','service',['Удалено'],{eventId:'del'})]};
 s.events.push({id:'del',date:'2025-01-05',time:'19:00',kind:'service',status:'held',deleted:true});
 s.singing={days:[{date:'2025-01-01',items:[{value:'Песня А'},{value:'Песня А'},{value:''}]}]};return s;
}
const analytics=s=>choirAnalytics(s,statistics(s,'2025-01-01','2025-12-31'),{asOf:'2025-12-31'});
test('Calendar comparisons: year-to-date, leap year, full/partial months and inclusive custom ranges',()=>{
 assert.deepEqual(comparisonPeriod('2024-01-01','2024-02-29'),{from:'2023-01-01',to:'2023-02-28',kind:'year'});
 assert.deepEqual(comparisonPeriod('2024-03-01','2024-03-31'),{from:'2024-02-01',to:'2024-02-29',kind:'month'});
 assert.deepEqual(comparisonPeriod('2025-11-01','2025-11-22'),{from:'2025-10-01',to:'2025-10-22',kind:'month'});
 assert.deepEqual(comparisonPeriod('2025-02-10','2025-02-12'),{from:'2025-02-07',to:'2025-02-09',kind:'days'});
 assert.deepEqual(comparisonPeriod('2025-02-10','2025-02-10'),{from:'2025-02-09',to:'2025-02-09',kind:'days'});
 assert.throws(()=>comparisonPeriod('2025-02-10','2025-02-01'));
});
test('Weighted percentages, unknown durations, cancellations, periods and improvement ranking',()=>{
 const s=fixture(),saved=structuredClone(s),a=analytics(s);
 assert.deepEqual([a.total.held,a.total.present,a.total.absent,a.total.late,a.total.minutes,a.total.knownMinutes,a.total.averageMinutes,a.total.percent,a.total.lateRate],[3,4,1,3,10,2,5,80,75]);
 assert.equal(a.months.length,12);assert.equal(a.months[1].percent,null);assert.equal(a.months[1].lateRate,null);assert.equal(a.total.cancelled,1);
 assert.equal(a.lateRows[0].name,'Анна');assert.equal(a.lateRows[0].previous.late,1);assert.equal(a.lateRows[0].dates.length,3);
 assert.equal(a.lateRows[1].name,'Борис');assert.equal(a.lateRows[1].late,0);assert.equal(a.lateRows[1].previous.late,1);
 assert.equal(a.durationBuckets.at(-1).count,1);assert.equal(a.voices.find(v=>v.key==='Бас').percent,50);
 assert.deepEqual(s,saved);assert.equal(a.events.length,3);
});
test('Choir works deduplicated per meeting; singing separate; no cancelled/deleted/nonparticipating/future works',()=>{
 const a=analytics(fixture());assert.equal(a.total.performances,3);assert.equal(a.total.uniqueSongs,2);assert.equal(a.total.practiced,1);assert.equal(a.total.repertoireServices,2);assert.equal(a.total.commonSongs,2);
 assert.deepEqual(a.topSongs,[{title:'Песня А',count:2},{title:'Песня Б',count:1}]);
 assert.equal(a.years[0].uniqueSongs,2);assert.equal(a.months.reduce((n,m)=>n+m.uniqueSongs,0),3);
});
test('Excluded membership and archived marks never enter lateness analytics',()=>{
 const s=fixture();s.members[0].history.push({from:'2025-01-01',status:'paused',level:'main'});
 const a=analytics(s);assert.equal(a.total.late,0);assert.equal(a.total.minutes,0);assert.equal(a.lateRows.find(r=>r.name==='Анна').late,0);
});
test('Public projection preserves aggregate data but strips identity and separate archives',()=>{
 const s=fixture(),p=publicReport(s,'2025-01-01','2025-12-31');
 assert.equal(p.stats.analytics.total.late,3);assert.deepEqual(p.stats.analytics.lateRows,[]);assert.equal(p.stats.analytics.repertoireAvailable,false);
 for(const secret of ['secret-a','secret-b','PRIVATE','Анна','Борис','Песня А','performances','commonSongs'])assert.equal(JSON.stringify(p).includes(secret),false,secret);
 s.share.names=true;const named=publicReport(s,'2025-01-01','2025-12-31');assert.equal(named.stats.analytics.lateRows.length,2);assert.equal(JSON.stringify(named).includes('secret-'),false);
});
test('Empty selected and comparison periods have no fabricated rates or durations',()=>{
 const s=initial('Пусто'),a=choirAnalytics(s,statistics(s,'2025-01-01','2025-12-31'));
 assert.equal(a.total.percent,null);assert.equal(a.total.lateRate,null);assert.equal(a.total.averageMinutes,null);assert.equal(a.previousHasRecordedAttendance,false);assert.deepEqual(a.lateRows,[]);
});

test('Unmarked held meetings do not invent zero attendance in averages',()=>{
 const s=fixture();s.events.push({id:'empty',date:'2025-01-07',time:'19:00',status:'held',kind:'rehearsal'});
 const a=analytics(s);assert.equal(a.total.held,4);assert.equal(a.total.heldWithMarks,3);assert.equal(a.total.averagePresent,1.3);
 s.marks={};const empty=analytics(s);assert.equal(empty.total.averagePresent,null);assert.equal(empty.total.percent,null);
});
