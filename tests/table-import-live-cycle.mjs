// Opt-in: a real Codex worker on a disposable server; no production database or Telegram token.
import assert from 'node:assert/strict';import {writeFileSync} from 'node:fs';import {setTimeout as sleep} from 'node:timers/promises';
const base='http://choir-import-preview-1762:18610';
const login=await fetch(base+'/auth/login',{method:'POST',redirect:'manual',headers:{Origin:base},body:new URLSearchParams({email:`live-${Date.now()}@example.test`,password:'Synthetic-live-password',action:'register'})});assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
async function api(path,body,raw=false){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{Origin:base,Cookie:cookie,'Content-Type':raw?'application/octet-stream':'application/json'},body:body?(raw?body:JSON.stringify(body)):undefined});const data=await r.json();if(!r.ok)throw Error(r.status+' '+JSON.stringify(data));return data}
const {id:choirId}=await api('/api/choirs',{collectiveType:'choir',name:'Изолированный полный цикл Codex'});
const tables={
 'Состав.csv':'Имя;Партия;В составе с;Статус;Состав\nАнна Примерова;Сопрано;2025-01-01;Активный;Основной\n',
 'Посещаемость спевок.csv':'Имя;2025-02-02\nАнна Примерова;+\nЛегенда;Плюс означает присутствовала. Спевка в 19:00.\n',
 'Хоровой репертуар на собраниях.csv':'Произведение;Дата исполнения\nУчебная песня А;2025-02-02\nУчебная песня Б;=TODAY()\n',
 'Общее пение.csv':'Песня (Песнь христианина том 1);Дата собрания\n1;2025-02-02\n'
};
const uploadIds=[];for(const [name,csv]of Object.entries(tables)){const r=await api('/api/table-import/uploads?choir='+choirId+'&name='+encodeURIComponent(name),Buffer.from(csv),true);uploadIds.push(r.file.id)}
const jobId=crypto.randomUUID();await api('/api/table-import/jobs',{id:jobId,choirId,uploadIds,categories:['members','attendance','repertoire','singing'],notes:'Перенесите историю. Все обычные даты достоверны. По TODAY() нужна фактическая дата — задайте вопрос. В составе один основной активный хорист.'});
let last='',replied=false,result;
for(let n=0;n<360;n++){await sleep(2000);const job=(await api('/api/table-import?choir='+choirId)).jobs.find(j=>j.id===jobId);if(job.status!==last){console.log('Real worker:',job.status,'round',job.round);last=job.status;}
 if(job.status==='failed')throw Error(job.error);
 if(job.status==='awaiting_reply'&&!replied){assert.equal(job.counts.repertoire,1);assert.equal(job.counts.members,1);assert.equal(job.counts.attendance,1);assert.equal(job.counts.singing,1);assert.match(job.messages.at(-1).text,/TODAY|формул|фактическ/);await api('/api/table-import/reply',{id:crypto.randomUUID(),jobId,round:job.round,text:'Фактическая дата исполнения «Учебная песня Б» вместо TODAY() — 2025-03-02. Остальные данные верны.'});replied=true;}
 if(job.status==='awaiting_reply'&&replied&&job.round>1)throw Error('Unexpected further question: '+job.messages.at(-1).text);
 if(job.status==='completed'){result=job;break;}
}
assert.ok(result,'Worker timed out');assert.equal(replied,true);assert.deepEqual(result.counts,{attendance:1,repertoire:2,singing:1,members:1});const choir=await api('/api/choirs/'+choirId);assert.equal(choir.state.members.length,1);assert.equal(choir.state.repertoire.meetings.length,2);const notifications=(await api('/api/table-import/notifications')).notifications;assert.equal(notifications.length,2);assert.equal(choir.revision,2);
const report={passed:true,model:'gpt-6-astra',rounds:result.round,counts:result.counts,notifications:notifications.length,revision:choir.revision,productionWrites:0};writeFileSync('outputs/ai-import-1762/live-cycle-results.json',JSON.stringify(report,null,2));writeFileSync('outputs/ai-import-1762/live-cycle-messages.json',JSON.stringify(result.messages,null,2));console.log(JSON.stringify(report));
