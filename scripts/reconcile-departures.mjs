import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {planDepartureHistory} from '../lib/departure-history.mjs';
process.umask(0o077);
const [action,input,output,asOf,markedFrom]=process.argv.slice(2);
const sha=s=>createHash('sha256').update(s).digest('hex');
if(action==='plan'){
 const rows=JSON.parse(readFileSync(input,'utf8'));
 if(rows.length!==1)throw Error('Укажите снимок ровно одного хора');
 const row=rows[0];
 const plan={choirId:row.id,revision:row.revision,stateHash:sha(row.state),...planDepartureHistory(JSON.parse(row.state),{asOf,markedFrom})};
 writeFileSync(output,JSON.stringify(plan,null,2),{mode:0o600});
 console.log(JSON.stringify({revision:plan.revision,changes:plan.changes.map(({name,lastPresent,from,originalFrom})=>({name,lastPresent,from,originalFrom})),skipped:plan.skipped}));
}else if(action==='apply'){
 const plan=JSON.parse(readFileSync(input,'utf8')),db=new DatabaseSync(output);
 db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
 try{
  const row=db.prepare('SELECT * FROM choirs WHERE id=?').get(plan.choirId);
  if(!row||row.revision!==plan.revision||sha(row.state)!==plan.stateHash)throw Error('Данные изменились после анализа: требуется новый план');
  const state=JSON.parse(row.state),fresh=planDepartureHistory(state,plan.rule);
  if(JSON.stringify(fresh.changes)!==JSON.stringify(plan.changes))throw Error('План не соответствует алгоритму');
  if(!plan.changes.length){db.exec('ROLLBACK');console.log('Изменений нет');}
  else{
   for(const change of plan.changes)state.members.find(m=>m.id===change.memberId).history=change.after;
   state.audit=[...(state.audit||[]),{at:new Date().toISOString(),actor:'owner-request-1674',type:'departureHistoryCorrection',rule:plan.rule,changes:plan.changes}].slice(-500);
   const encoded=JSON.stringify(state);
   if(Buffer.byteLength(encoded)>1700000)throw Error('Достигнут размер архива');
   const result=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').run(encoded,plan.choirId,plan.revision);
   if(result.changes!==1)throw Error('Конфликт версии');
   db.exec('COMMIT');console.log(JSON.stringify({applied:true,members:plan.changes.length,revision:plan.revision+1}));
  }
 }catch(e){db.exec('ROLLBACK');throw e;}finally{db.close();}
}else throw Error('plan snapshot.json plan.json asOf markedFrom | apply plan.json database.sqlite');
