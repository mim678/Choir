import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';
const base=process.env.BASE_URL||'http://choir-import-preview-1762:18610';if(!base.startsWith('http://choir-import-preview-1762:'))throw Error('Disposable test server required');
const token='isolated-test-1762-token',suffix=Date.now();
async function signup(email){const r=await fetch(base+'/auth/login',{method:'POST',redirect:'manual',headers:{Origin:base},body:new URLSearchParams({email,password:'Synthetic-test-password',action:'register'})});assert.equal(r.status,303);return r.headers.get('set-cookie').split(';')[0]}
const cookie=await signup(`owner-${suffix}@example.test`),other=await signup(`other-${suffix}@example.test`);
async function request(path,body,{auth=cookie,origin=base,method=body?'POST':'GET',raw=false}={}){const r=await fetch(base+path,{method,headers:{Origin:origin,Cookie:auth,'Content-Type':raw?'application/octet-stream':'application/json'},body:body?(raw?body:JSON.stringify(body)):undefined});let data;try{data=await r.json()}catch{data={}}return {http:r.status,...data}}
async function internal(action,data){const r=await fetch(base+'/internal/table-import/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});return {http:r.status,...await r.json()}}
const choir=(await request('/api/choirs',{collectiveType:'choir',name:'Тестовый изолированный импорт'})).id;
assert.equal((await request('/api/table-import?choir='+choir,null,{auth:other})).http,403);
assert.equal((await request('/api/table-import/uploads?choir='+choir+'&name=bad.csv',Buffer.from('a,b'),{raw:true,origin:'https://wrong.test'})).http,403);
assert.equal((await request('/api/table-import/uploads?choir='+choir+'&name=bad.exe',Buffer.from('a,b'),{raw:true})).http,400);
const csv='Произведение;Дата исполнения на собрании\nУчебная песня;2025-02-02\nНеясная песня;=TODAY()\n';
const uploaded=await request('/api/table-import/uploads?choir='+choir+'&name=example.csv',Buffer.from(csv),{raw:true});assert.equal(uploaded.http,201);assert.equal(uploaded.file.cellCount,6);
const jobId=crypto.randomUUID();const submitted=await request('/api/table-import/jobs',{id:jobId,choirId:choir,uploadIds:[uploaded.file.id],categories:['repertoire'],notes:'Это история исполнений хора на собраниях.'});assert.equal(submitted.http,201);
const job=(await internal('claim',{})).job;assert.equal(job.id,jobId);const ref=`${uploaded.file.id}/0/`,empty={summary:'Разобрана таблица.',attendance:[],members:[],singing:[],repertoire:[],questions:[]};
const record={source:ref+'B2',date:'2025-02-02',kind:'service',time:'',label:'',title:'Учебная песня',rehearsedBy:'',conductedBy:''};
assert.equal((await internal('result',{...job,plan:{...empty,repertoire:[record],questions:[{source:ref+'B3',question:'Укажите дату вместо TODAY()'}]}})).status,'awaiting_reply');
assert.equal((await request('/api/choirs/'+choir)).state.repertoire.meetings.length,1);
const notice=(await request('/api/table-import/notifications')).notifications[0];assert.equal(notice.jobId,jobId);assert.match(notice.body,/Укажите дату/);assert.equal((await request('/api/table-import/notifications',null,{auth:other})).notifications.length,0);
await request('/api/table-import/notifications/read',{jobId});assert.ok((await request('/api/table-import/notifications')).notifications[0].readAt);
assert.equal((await request('/api/table-import/reply',{id:crypto.randomUUID(),jobId,round:1,text:'Фактическая дата 2025-03-02.'})).http,200);
const next=(await internal('claim',{})).job;assert.equal((await internal('result',{...next,plan:{...empty,repertoire:[record,{...record,source:ref+'B3',date:'2025-03-02',title:'Неясная песня'}]}})).status,'completed');
const after=await request('/api/choirs/'+choir);assert.equal(after.state.repertoire.meetings.length,2);assert.equal(after.revision,2);assert.equal((await internal('result',{...next,plan:empty})).http,409);
assert.equal((await request('/api/table-import?choir='+choir)).jobs[0].counts.repertoire,2);
const result={passed:true,checks:['real CSV upload','invalid type','CSRF','ownership','queue','partial import','notification/read','reply','volatile date clarification','duplicate skip','stale callback'],productionWrites:0};writeFileSync('outputs/ai-import-1762/runtime-results.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
