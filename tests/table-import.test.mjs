import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {tr} from '../lib/i18n.mjs';
import {initial,statistics} from '../lib/domain.mjs';
import {applyTablePlan,importContext} from '../lib/table-import.mjs';
import {createTableImports} from '../standalone/table-import-service.mjs';
const empty=()=>({summary:'Разобраны листы таблицы.',members:[],attendance:[],repertoire:[],singing:[],questions:[]});
const files=[{id:'file-12345',name:'example.xlsx',hash:'abc',parsed:{cellCount:8,sheets:[{index:0,name:'Лист',cells:Array.from({length:8},(_,i)=>({cell:'A'+(i+1),value:'Данные'}))}]}}];
const source=n=>`file-12345/0/A${n}`;
const member=()=>({source:source(1),name:'Анна Примерова',voice:'Сопрано',from:'2025-01-01',status:'active',level:'main',inferred:false});
const attendance=()=>({source:source(2),name:'Анна Примерова',voice:'Сопрано',date:'2025-02-02',kind:'rehearsal',time:'19:00',label:'',status:'present',late:false,lateMinutes:-1});
const repertoire=()=>({source:source(3),date:'2025-02-02',kind:'service',time:'',label:'',title:'Учебная песня',rehearsedBy:'',conductedBy:''});
const singing=()=>({source:source(4),date:'2025-02-02',label:'',value:'1',regent:'Регент Примеров',pianist:''});
const options={categories:['members','attendance','repertoire','singing'],files,actor:'user',jobId:'job-12345'};
const apply=(s,p,opts={})=>applyTablePlan(s,p,{...options,...opts});
function complete(){return {...empty(),members:[member()],attendance:[attendance()],repertoire:[repertoire()],singing:[singing()]}}

test('All four categories added, existing settings/other sections intact and usable in statistics',()=>{
 const s=initial('Тестовый хор'),before=structuredClone(s),r=apply(s,complete());assert.deepEqual(s,before);assert.deepEqual(r.counts,{members:1,attendance:1,repertoire:1,singing:1});assert.deepEqual(r.questions,[]);assert.equal(r.receipts.length,4);
 assert.deepEqual(r.state.share,s.share);assert.deepEqual(r.state.schedules,s.schedules);assert.equal(r.state.repertoire.meetings[0].items[0].conductedBy,'');assert.equal(r.state.singing.days[0].items[0].value,'1');assert.equal(statistics(r.state,'2025-01-01','2025-12-31').present,1);
 const repeated=apply(r.state,complete(),{receipts:new Set(r.receipts)});assert.equal(repeated.changed,false);assert.equal(repeated.skipped,4);assert.deepEqual(repeated.state,r.state);
 const otherFile=apply(r.state,complete());assert.equal(otherFile.changed,false);assert.equal(otherFile.skipped,4);
});
test('import context, generated headings and reports follow the group terminology; source labels are preserved',()=>{
 for(const type of ['children','youth','other'])for(const language of ['ru','en','de']){
  const state=initial('Название владельца',undefined,type);
  const label=source=>tr(source,[],language,type);
  const context=importContext(state,options.categories,language);
  assert.equal(context.terminology.rehearsal,label('Спевка'));
  const plan=complete();
  const result=apply(state,plan,{language});
  assert.equal(result.state.events[0].title,label('Спевка'));
  assert.ok(result.report.includes(label('Состав хористов')));
  plan.attendance[0].label='Спевка';
  assert.equal(apply(state,plan,{language}).state.events[0].title,'Спевка');
 }
 for(const type of ['choir','orchestra']){
  const state=initial('Архив',undefined,type);
  assert.equal(importContext(state,options.categories).terminology,undefined);
  assert.equal(apply(state,complete()).state.events[0].title,'Спевка');
 }
});
test('Source receipts survive reupload under a new file id',()=>{const r=apply(initial('Тест'),complete());const f=structuredClone(files);f[0].id='file-67890';const p=complete();for(const k of options.categories)for(const row of p[k])row.source=row.source.replace('file-12345','file-67890');const next=apply(r.state,p,{files:f,receipts:new Set(r.receipts)});assert.equal(next.skipped,4);assert.equal(next.changed,false)});
test('Unselected category and invented source never write, known rows import partially',()=>{const p=complete();p.repertoire.push({...repertoire(),source:'forged'});const r=apply(initial('Тест'),p,{categories:['repertoire']});assert.equal(r.counts.repertoire,1);assert.equal(r.questions.length,4);assert.equal(r.state.members.length,0);assert.equal(r.state.events.length,0)});
test('No implicit members for attendance, no blank-to-absent conversion',()=>{const r=apply(initial('Тест'),{...empty(),attendance:[attendance()]},{categories:['attendance']});assert.equal(r.changed,false);assert.match(r.report,/не найден/);assert.equal(r.state.events.length,0)});
test('Conflicting marks and membership history are preserved',()=>{const old=apply(initial('Тест'),complete()).state;const p={...empty(),attendance:[{...attendance(),status:'absent'}],members:[{...member(),from:'2025-02-02',status:'left'}]};const r=apply(old,p);assert.equal(r.changed,false);assert.match(r.report,/другая отметка/);assert.deepEqual(r.state,old)});
test('Ambiguous names and dates, future entries, unknown song numbers are questions',()=>{const s=apply(initial('Тест'),complete()).state;s.members.push({...structuredClone(s.members[0]),id:'homonym'});const r=apply(s,{...empty(),attendance:[attendance()],repertoire:[{...repertoire(),date:'2099-01-01'}],singing:[{...singing(),value:'999999'}]});assert.equal(r.questions.length,3);assert.equal(r.changed,false)});
test('Volatile TODAY requires actual date explicitly in user answer',()=>{const f=structuredClone(files);f[0].parsed.sheets[0].cells[2]={cell:'A3',value:'=TODAY()',formula:true};const p={...empty(),repertoire:[repertoire()]};assert.equal(apply(initial('Тест'),p,{files:f}).changed,false);assert.equal(apply(initial('Тест'),p,{files:f,userText:'Фактическая дата 02.02.2025'}).counts.repertoire,1)});
test('Multiple same-day services are not merged without a discriminator',()=>{const s=apply(initial('Тест'),complete()).state;s.repertoire.meetings.push({...structuredClone(s.repertoire.meetings[0]),id:'second'});const r=apply(s,{...empty(),repertoire:[{...repertoire(),title:'Вторая песня'}]});assert.equal(r.changed,false);assert.match(r.report,/несколько встреч/)});
test('Cancelled events and excluded membership never receive marks',()=>{for(const scenario of ['cancelled','left','deleted']){const s=apply(initial('Тест'),complete()).state;s.marks={};if(scenario==='left')s.members[0].history[0].status='left';else if(scenario==='deleted')s.events[0].deleted=true;else s.events[0].status='cancelled';const r=apply(s,{...empty(),attendance:[attendance()]});assert.equal(r.changed,false);assert.deepEqual(r.state,s)}});
test('Current concurrent edits survive append; previous service version increments',()=>{const s=apply(initial('Тест'),complete()).state;s.repertoire.meetings[0].notes='Свежая ручная заметка';const r=apply(s,{...empty(),repertoire:[{...repertoire(),source:source(5),title:'Новая песня'}]});assert.equal(r.counts.repertoire,1);assert.equal(r.state.repertoire.meetings[0].notes,'Свежая ручная заметка');assert.equal(r.state.repertoire.meetings[0].items.length,2);assert.equal(r.state.repertoire.meetings[0].version,2)});
test('Agent context excludes secrets, identities, invitations, marks and unselected sections',()=>{const s=apply(initial('Тест'),complete()).state;const context=importContext(s,['repertoire']);assert.deepEqual(context.members,[]);assert.deepEqual(context.singing,[]);assert.equal(context.share,undefined);assert.equal(context.editors,undefined);assert.equal(context.marks,undefined)});

function setup(){const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY);INSERT INTO accounts VALUES('user-12345'),('other-12345');CREATE TABLE choirs(id TEXT PRIMARY KEY,owner TEXT,state TEXT,revision INTEGER);CREATE TABLE telegram_links(account_id TEXT PRIMARY KEY,chat_id TEXT);INSERT INTO telegram_links VALUES('user-12345','123456');`);db.prepare('INSERT INTO choirs VALUES(?,?,?,0)').run('choir-12345','user-12345',JSON.stringify(initial('Тест')));let at=Date.now();const sent=[];const service=createTableImports({db,current:r=>r.headers.user?{userId:r.headers.user}:null,workerToken:'private-test-token',origin:'https://example.test',now:()=>at,parser:async()=>files[0].parsed,send:async(method,p)=>{sent.push(p);return {message_id:1}}});
 const request=async(path,body,who='user-12345',method=body?'POST':'GET')=>{const response=await service.route({method,headers:{user:who}},new URL('https://example.test/api/table-import'+path),Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body||{})));return {status:response.status,...await response.json()}};
 const internal=async(action,p,token='private-test-token')=>{const response=await service.internal({method:'POST',headers:{authorization:'Bearer '+token}},new URL('https://example.test/internal/table-import/'+action),Buffer.from(JSON.stringify(p)));return {status:response.status,...await response.json()}};
 async function upload(){const r=await request('/uploads?choir=choir-12345&name=table.csv',Buffer.from('value'));assert.equal(r.status,201);return r.file.id}
 async function submit(uploadId=undefined,jobId='job-12345'){const fid=uploadId||await upload();return request('/jobs',{id:jobId,choirId:'choir-12345',uploadIds:[fid],categories:['repertoire'],notes:''})}
 return {db,service,request,internal,upload,submit,sent,advance:ms=>at+=ms};}
test('Queue: ownership, no CSRF bypass from UI, claim token, idempotent submit, partial apply and reply',async t=>{const f=setup();t.after(()=>f.db.close());assert.equal((await f.request('?choir=choir-12345',null,'other-12345')).status,403);assert.equal((await f.request('?choir=choir-12345',null,'')).status,401);const file=await f.upload();assert.equal((await f.request('/jobs',{id:'job-12345',choirId:'choir-12345',uploadIds:[file],categories:['repertoire'],notes:''},'other-12345')).status,403);
 assert.equal((await f.submit(file)).status,201);assert.equal((await f.submit(file)).job.id,'job-12345');assert.equal(f.db.prepare('SELECT count(*) AS n FROM table_import_jobs').get().n,1);assert.equal((await f.internal('claim',{},'bad')).status,403);
 const {job}=await f.internal('claim',{});assert.equal(job.files.length,1);assert.equal((await f.internal('claim',{})).job,null);const proof={id:job.id,round:job.round,lease:job.lease};const plan={...empty(),repertoire:[{...repertoire(),source:`${file}/0/A3`}],questions:[{source:`${file}/0/A8`,question:'Какой год указан в последней строке?'}]};
 assert.equal((await f.internal('result',{...proof,plan})).status,'awaiting_reply');assert.equal(f.db.prepare('SELECT revision FROM choirs').get().revision,1);assert.equal((await f.internal('result',{...proof,plan})).status,409);
 assert.equal((await f.request('/notifications',null,'other-12345')).notifications.length,0);assert.equal((await f.request('/notifications')).notifications.length,1);await f.service.flush();assert.equal(f.sent.length,1);assert.equal(f.sent[0].chat_id,'123456');assert.match(f.sent[0].reply_markup.inline_keyboard[0][0].url,/import=job-12345/);
 const reply={id:'reply-12345',jobId:job.id,round:1,text:'Это 2025 год.'};assert.equal((await f.request('/reply',reply,'other-12345')).status,404);assert.equal((await f.request('/reply',reply)).job.round,2);assert.equal((await f.request('/reply',reply)).job.round,2);const next=(await f.internal('claim',{})).job;assert.equal(next.messages.length,3);
 const result=await f.internal('result',{id:next.id,round:next.round,lease:next.lease,plan:{...empty(),repertoire:[{...repertoire(),source:`${file}/0/A3`},{...repertoire(),source:`${file}/0/A8`,date:'2025-03-02'}]}});assert.equal(result.status,'completed');assert.equal(result.counts.repertoire,1);assert.equal(f.db.prepare('SELECT revision FROM choirs').get().revision,2);assert.equal((await f.request('/notifications')).notifications.length,2);
});
test('Queue lease expiry recovers, stale callback fenced, cancellation preserves applied state',async t=>{const f=setup();t.after(()=>f.db.close());await f.submit();const first=(await f.internal('claim',{})).job;f.advance(181000);const second=(await f.internal('claim',{})).job;assert.notEqual(second.lease,first.lease);assert.equal((await f.internal('result',{...first,plan:empty()})).status,409);await f.request('/cancel',{jobId:second.id});assert.equal((await f.internal('result',{...second,plan:empty()})).status,409);assert.equal(f.db.prepare('SELECT revision FROM choirs').get().revision,0)});
test('State and receipts roll back together on notification failure',async t=>{const f=setup();t.after(()=>f.db.close());await f.submit();const job=(await f.internal('claim',{})).job;f.db.exec("CREATE TRIGGER reject_notice BEFORE INSERT ON table_import_notifications BEGIN SELECT RAISE(ABORT,'test'); END");const r=await f.internal('result',{...job,plan:{...empty(),repertoire:[{...repertoire(),source:`${job.files[0].id}/0/A3`}]}});assert.equal(r.status,400);assert.equal(f.db.prepare('SELECT revision FROM choirs').get().revision,0);assert.equal(f.db.prepare('SELECT count(*) AS n FROM table_import_receipts').get().n,0);assert.equal(f.db.prepare('SELECT status FROM table_import_jobs').get().status,'processing')});
test('Active user quota, failed retry, immutable foreign uploads and unlink notification handling',async t=>{const f=setup();t.after(()=>f.db.close());const upload=await f.upload();await f.submit(upload);const another=await f.upload();assert.equal((await f.submit(another,'job-67890')).status,409);await f.request('/uploads/delete',{id:another},'other-12345');assert.equal(f.db.prepare('SELECT count(*) AS n FROM table_import_uploads WHERE id=?').get(another).n,1);const job=(await f.internal('claim',{})).job;await f.internal('failure',job);f.db.exec('DELETE FROM telegram_links');await f.service.flush();assert.equal(f.sent.length,0);assert.equal((await f.request('/reply',{id:'retry-12345',jobId:job.id,round:1,text:''})).job.status,'queued')});

test('Earlier observed membership can be added without rewriting later pauses or return',()=>{const s=apply(initial('Тест'),complete()).state;const old=structuredClone(s.members[0].history);const r=apply(s,{...empty(),members:[{...member(),from:'2020-01-01',inferred:true}],attendance:[{...attendance(),date:'2020-02-02'}]});assert.equal(r.counts.members,1);assert.equal(r.counts.attendance,1);assert.deepEqual(r.state.members[0].history.slice(1),old);assert.equal(statistics(r.state,'2020-01-01','2020-12-31').present,1)});
test('Several songs sharing a date cell all import, exact duplicates do not',()=>{const p={...empty(),repertoire:[repertoire(),{...repertoire(),title:'Другой текст'},repertoire()]};const r=apply(initial('Тест'),p);assert.equal(r.counts.repertoire,2);assert.equal(r.skipped,1);assert.equal(r.state.repertoire.meetings[0].items.length,2)});
