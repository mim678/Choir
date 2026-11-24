import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {mergeSequentialMembers} from '../lib/member-merge.mjs';
const [action,input,output,sourceId,targetId]=process.argv.slice(2);
const hash=s=>createHash('sha256').update(s).digest('hex');
if(action==='plan'){
 const rows=JSON.parse(readFileSync(input,'utf8'));
 if(rows.length!==1)throw Error('Нужен снимок ровно одного хора');
 const row=rows[0],{summary}=mergeSequentialMembers(JSON.parse(row.state),sourceId,targetId);
 const plan={choirId:row.id,revision:row.revision,stateHash:hash(row.state),...summary};
 writeFileSync(output,JSON.stringify(plan,null,2),{mode:0o600});console.log(JSON.stringify(plan));
}else if(action==='apply'){
 const {DatabaseSync}=await import('node:sqlite'),plan=JSON.parse(readFileSync(input,'utf8')),db=new DatabaseSync(output);
 db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
 try{
  const row=db.prepare('SELECT * FROM choirs WHERE id=?').get(plan.choirId);
  if(!row||row.revision!==plan.revision||hash(row.state)!==plan.stateHash)throw Error('Данные изменились после анализа: требуется новый план');
  const {state,summary}=mergeSequentialMembers(JSON.parse(row.state),plan.sourceId,plan.targetId);
  for(const [key,value] of Object.entries(summary))if(plan[key]!==value)throw Error('План не соответствует данным');
  state.audit=[...(state.audit||[]),{at:new Date().toISOString(),actor:'owner-request-1697',type:'memberMerge',...summary}].slice(-500);
  const result=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').run(JSON.stringify(state),row.id,row.revision);
  if(result.changes!==1)throw Error('Конфликт версии');
  db.exec('COMMIT');console.log(JSON.stringify({applied:true,revision:row.revision+1,...summary}));
 }catch(e){db.exec('ROLLBACK');throw e}finally{db.close()}
}else throw Error('plan snapshot.json plan.json sourceId targetId | apply plan.json database.sqlite');
