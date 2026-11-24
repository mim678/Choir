import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,applyCommand,calendar,statistics,expected,phase,validateImport,today,eventTitle} from '../lib/domain.mjs';
const cmd=(s,type,payload={},owner=true)=>applyCommand(s,{id:crypto.randomUUID(),type,payload},'user',owner);
function fixture(){let s=initial('Тестовый хор');s=cmd(s,'member',{name:'Тестовый участник',from:'2025-01-01'});s=cmd(s,'event',{date:'2025-02-04',time:'19:00',title:'Спевка'});return s;}
const mark=(s,v,before=null)=>cmd(s,'marks',{eventId:s.events[0].id,changes:[{memberId:s.members[0].id,value:v,before}]});
test('Все вторники февраля, без дублей при повторном чтении',()=>{const s=initial('Хор');s.schedules=[{from:'2025-02-01',weekday:2,time:'19:00'}];assert.deepEqual(calendar(s,'2025-02-01','2025-02-28').map(e=>e.date),['2025-02-04','2025-02-11','2025-02-18','2025-02-25']);assert.equal(s.events.length,0);});
test('Смена дня недели сохраняет старое расписание до даты изменения',()=>{const s=initial('Хор');s.schedules=[{from:'2025-02-01',weekday:2,time:'19:00'},{from:'2025-02-15',weekday:4,time:'18:00'}];assert.deepEqual(calendar(s,'2025-02-01','2025-02-28').map(e=>e.date),['2025-02-04','2025-02-11','2025-02-20','2025-02-27']);});
test('Регулярная спевка материализуется при отмене без дублирования',()=>{let s=initial('Хор');s.schedules=[{from:'2025-02-01',weekday:2,time:'19:00'}];s=cmd(s,'eventStatus',{eventId:'regular:2025-02-04',status:'cancelled',reason:'Праздник'});const list=calendar(s,'2025-02-01','2025-02-28');assert.equal(list.length,4);assert.equal(list[0].reason,'Праздник');assert.equal(list[0].status,'cancelled');});
test('Отмена требует непустой причины',()=>{const s=fixture();assert.throws(()=>cmd(s,'eventStatus',{eventId:s.events[0].id,status:'cancelled',reason:'  '}));});
test('Отмена исключает событие из статистики, восстановление сохраняет отметки',()=>{let s=mark(fixture(),['present',false,null]);s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});assert.equal(statistics(s,'2025-01-01','2025-12-31').present,1);s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'cancelled',reason:'Отмена'});assert.equal(statistics(s,'2025-01-01','2025-12-31').present,0);s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});assert.equal(statistics(s,'2025-01-01','2025-12-31').present,1);});
test('Отметки отменённой спевки запрещены',()=>{let s=fixture();s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'cancelled',reason:'Отмена'});assert.throws(()=>mark(s,['present',false,null]));});
test('Неотмеченный участник не превращается в отсутствующего',()=>{let s=fixture();s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});const r=statistics(s,'2025-01-01','2025-12-31');assert.equal(r.percent,null);assert.equal(r.absent,0);assert.equal(r.unknown,1);});
test('Опоздавший присутствовал, минуты учитываются отдельно',()=>{let s=fixture();s.lateEnabled=true;s=mark(s,['present',true,12]);s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});const r=statistics(s,'2025-01-01','2025-12-31');assert.equal(r.present,1);assert.equal(r.late,1);assert.equal(r.minutes,12);assert.equal(r.percent,100);});
test('Отключённый учёт опозданий и отрицательные минуты валидируются',()=>{let s=fixture();assert.throws(()=>mark(s,['present',true,5]));s.lateEnabled=true;assert.throws(()=>mark(s,['present',true,-1]));});
test('Освобождение исключено из знаменателя',()=>{let s=fixture();s.marks[s.events[0].id]={[s.members[0].id]:['excused',false,null]};s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});const r=statistics(s,'2025-01-01','2025-12-31');assert.equal(r.excused,1);assert.equal(r.percent,null);});
test('Пауза, возвращение и выход действуют только на свои даты',()=>{let s=fixture();const id=s.members[0].id;for(const [from,status]of [['2025-02-01','paused'],['2025-03-01','active'],['2025-04-01','left']])s=cmd(s,'phase',{memberId:id,from,status,level:'main',scope:'all'});const m=s.members[0];assert.equal(expected(m,{date:'2025-01-15',kind:'rehearsal'}),true);assert.equal(expected(m,{date:'2025-02-04',kind:'rehearsal'}),false);assert.equal(expected(m,{date:'2025-03-04',kind:'rehearsal'}),true);assert.equal(expected(m,{date:'2025-04-04',kind:'rehearsal'}),false);});
test('Trial автоматически исключён из выступлений даже с прежним scope=all',()=>{let s=fixture();s=cmd(s,'phase',{memberId:s.members[0].id,from:'2025-01-01',status:'active',level:'trial',scope:'all'});assert.equal(phase(s.members[0],'2025-01-01').scope,'rehearsals');assert.equal(expected(s.members[0],s.events[0]),true);for(const kind of ['concert','service'])assert.equal(expected(s.members[0],{date:'2025-02-04',kind}),false);});
test('Прежний scope=rehearsals больше не исключает основной состав из выступлений',()=>{const s=fixture();s.members[0].history[0].scope='rehearsals';assert.equal(expected(s.members[0],{date:'2025-02-04',kind:'concert'}),true);});
test('Новый участник trial без scope и переход в основной состав по дате',()=>{let s=initial('Хор');s=cmd(s,'member',{name:'Участник',from:'2025-01-01',level:'trial'});assert.equal(s.members[0].history[0].scope,'rehearsals');s=cmd(s,'phase',{memberId:s.members[0].id,from:'2025-03-01',status:'active',level:'main'});assert.equal(expected(s.members[0],{date:'2025-02-04',kind:'concert'}),false);assert.equal(expected(s.members[0],{date:'2025-03-04',kind:'concert'}),true);});
test('Нельзя поставить пропуск выступления участнику trial; в статистике его нет',()=>{let s=fixture();s=cmd(s,'phase',{memberId:s.members[0].id,from:'2025-01-01',status:'active',level:'trial'});s.events[0].kind='concert';assert.throws(()=>mark(s,['absent',false,null]));s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});assert.equal(statistics(s,'2025-01-01','2025-12-31').rows.length,0);});
test('Импорт нормализует scope по level и принимает историю без scope',()=>{const s=fixture();s.members[0].history[0].level='trial';delete s.members[0].history[0].scope;const out=validateImport({format:'choir-import-v1',members:s.members,events:s.events,marks:{}});assert.equal(out.members[0].history[0].scope,'rehearsals');});
test('Конфликт двух устройств не перезаписывает отметку',()=>{let s=mark(fixture(),['present',false,null]);assert.throws(()=>mark(s,['absent',false,null]),e=>e.status===409);assert.equal(s.marks[s.events[0].id][s.members[0].id][0],'present');});
test('Идемпотентный повтор команды не создаёт дубль',()=>{const c={id:'same-command',type:'member',payload:{name:'Участник',from:'2025-01-01'}};const s=applyCommand(initial('Хор'),c,'user');assert.equal(applyCommand(s,c,'user').members.length,1);});
test('Помощник не меняет публикацию и расписание',()=>{const s=fixture();assert.throws(()=>cmd(s,'share',{enabled:true},false),e=>e.status===403);assert.throws(()=>cmd(s,'schedule',{from:today(),weekday:2,time:'19:00'},false),e=>e.status===403);});
test('Добавленная спевка существует рядом с регулярной в тот же день',()=>{let s=initial('Хор');s.schedules=[{from:'2025-02-01',weekday:2,time:'19:00'}];s=cmd(s,'event',{date:'2025-02-04',time:'12:00',title:'Дополнительная'});assert.equal(calendar(s,'2025-02-04','2025-02-04').length,2);});
test('Снятие отметки возвращает состояние не отмечен',()=>{let s=mark(fixture(),['present',false,null]);s=mark(s,null,['present',false,null]);assert.equal(s.marks[s.events[0].id][s.members[0].id],undefined);});
test('Неизвестные даты и даты 30 февраля отклоняются',()=>{assert.throws(()=>cmd(initial('Хор'),'event',{date:'2025-02-30',time:'19:00'}));});
test('Импорт не допускает отметки неизвестного участника',()=>{const s=fixture();assert.throws(()=>validateImport({format:'choir-import-v1',members:s.members,events:s.events,marks:{[s.events[0].id]:{unknown:['present',false,null]}}}));});
test('Импорт запрещён в непустой коллектив',()=>{assert.throws(()=>cmd(fixture(),'import',{data:{format:'choir-import-v1',members:[],events:[],marks:{}}}));});
test('Ротация публичной ссылки меняет секрет',()=>{const s=fixture(),n=cmd(s,'share',{enabled:true,names:false,rotate:true});assert.notEqual(n.share.token,s.share.token);assert.equal(n.share.names,false);});
test('Пауза исключает событие из процента даже при сохранённой старой отметке',()=>{let s=mark(fixture(),['absent',false,null]);s=cmd(s,'eventStatus',{eventId:s.events[0].id,status:'held'});s=cmd(s,'phase',{memberId:s.members[0].id,from:'2025-02-01',status:'paused',level:'main',scope:'all'});const r=statistics(s,'2025-01-01','2025-12-31');assert.equal(r.absent,0);assert.equal(r.percent,null);assert.equal(s.marks[s.events[0].id][s.members[0].id][0],'absent');});

test('Новые освобождения запрещены; архивную отметку можно заменить или снять',()=>{
 let s=fixture();assert.throws(()=>mark(s,['excused',false,null]));
 const before=['excused',false,null];s.marks[s.events[0].id]={[s.members[0].id]:before};
 const imported=validateImport({format:'choir-import-v1',members:s.members,events:s.events,marks:s.marks});
 assert.deepEqual(imported.marks,s.marks);
 assert.equal(mark(s,['present',false,null],before).marks[s.events[0].id][s.members[0].id][0],'present');
 assert.equal(mark(s,null,before).marks[s.events[0].id][s.members[0].id],undefined);
});
test('Старое название очищается во всех календарях и отчётах без изменения архива',()=>{
 let s=fixture();s.events[0].title='Внеплановая спевка';s.events[0].status='held';
 assert.equal(eventTitle('ВНЕПЛАНОВАЯ встреча'),'Встреча');
 assert.equal(calendar(s,'2025-02-01','2025-02-28')[0].title,'Спевка');
 assert.equal(statistics(s,'2025-01-01','2025-12-31').events[0].title,'Спевка');
 assert.equal(s.events[0].title,'Внеплановая спевка');
});

test('Создание по выбранной дате возвращается по точному ID, повторы не дублируют встречу',()=>{
 const s=fixture(),eventId=crypto.randomUUID(),command={id:crypto.randomUUID(),type:'event',payload:{eventId,date:s.events[0].date,time:s.events[0].time}};
 const next=applyCommand(s,command,'user',false);
 assert.equal(next.events.length,2);assert.equal(next.events[1].id,eventId);
 assert.equal(applyCommand(next,command,'user',false).events.length,2);
 const marked=cmd(next,'marks',{eventId,changes:[{memberId:s.members[0].id,before:null,value:['present',false,null]}]},false);
 assert.deepEqual(marked.marks[eventId][s.members[0].id],['present',false,null]);
 assert.equal(marked.marks[s.events[0].id],undefined);
});
test('Занятый и зарезервированный ID не подменяет встречу или расписание',()=>{
 const s=fixture();
 for(const eventId of [s.events[0].id,'regular:2025-02-04','__proto__','constructor','prototype',''])assert.throws(()=>cmd(s,'event',{eventId,date:'2025-02-04',time:'19:00'}));
});
