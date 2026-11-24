import {writeFileSync} from 'node:fs';
import {runImportAgent} from './import-agent.mjs';
const base=process.env.IMPORT_APP_URL||'http://app:18610',token=process.env.IMPORT_WORKER_TOKEN;
if(!token)throw Error('IMPORT_WORKER_TOKEN is required');
process.umask(0o077);
let stopping=false,controller;
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;controller?.abort()});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const heartbeat=()=>writeFileSync('/tmp/import-worker-heartbeat',String(Date.now()));
async function post(action,data){const r=await fetch(`${base}/internal/table-import/${action}`,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Object.assign(Error('Import API '+r.status),{status:r.status});return r.json()}
heartbeat();
while(!stopping){let job,timer;
 try{
  const claimed=await post('claim',{});heartbeat();job=claimed.job;if(!job){await wait(5000);continue;}
  const proof={id:job.id,round:job.round,lease:job.lease};controller=new AbortController();let lastLease=Date.now();
  timer=setInterval(()=>{if(Date.now()-lastLease>120000)controller.abort();void post('heartbeat',proof).then(()=>{lastLease=Date.now();heartbeat()}).catch(e=>{if(e.status===409)controller.abort()})},20000);
  console.log('Import started',job.id,'round',job.round);
  const plan=await runImportAgent(job,{signal:controller.signal});
  let committed=false;for(let attempt=0;attempt<3&&!committed;attempt++){try{await post('result',{...proof,plan});committed=true}catch(e){if(e.status===409){committed=true;break}if(attempt===2)throw e;await wait(3000)}}
  console.log('Import finished',job.id);
 }catch(e){console.error('Import worker:',e.status||e.message?.replace(/[^a-zA-Z0-9 ()]/g,'').slice(0,100));if(job&&!stopping)try{await post('failure',{id:job.id,round:job.round,lease:job.lease})}catch{}await wait(5000);
 }finally{clearInterval(timer);controller=null;heartbeat()}
}
