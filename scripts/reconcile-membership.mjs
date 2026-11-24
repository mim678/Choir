// Run from the repository; for production pipe this script into the confirmed
// container after copying lib/domain.mjs + lib/membership-history.mjs to /tmp.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {planMembershipHistory} from '../lib/membership-history.mjs';
const [action,input,output,...args]=process.argv.slice(2);
const sha=s=>createHash('sha256').update(s).digest('hex');
if(action==='plan'){
 const rows=JSON.parse(readFileSync(input,'utf8'));
 if(rows.length!==1)throw Error('Укажите снимок ровно одного хора');
 const row=rows[0],state=JSON.parse(row.state),[asOf,minDays='60',minMeetings='6']=args;
 const plan={choirId:row.id,revision:row.revision,stateHash:sha(row.state),...planMembershipHistory(state,{asOf,minDays:Number(minDays),minMeetings:Number(minMeetings)})};
 writeFileSync(output,JSON.stringify(plan,null,2),{mode:0o600});
 console.log(JSON.stringify({joined:plan.joined.length,correctJoins:plan.joined.filter(m=>m.alreadyCorrect).length,membersChanged:plan.changes.length,pauses:plan.changes.reduce((n,m)=>n+m.pauses.length,0),newCurrentPauses:plan.changes.filter(m=>m.currentBefore==='active'&&m.currentAfter==='paused').map(m=>m.name),skipped:plan.skipped}));
}else if(action==='apply'){
 const {DatabaseSync}=await import('node:sqlite');
 const plan=JSON.parse(readFileSync(input,'utf8')),db=new DatabaseSync(output);
 db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
 try{
  const row=db.prepare('SELECT * FROM choirs WHERE id=?').get(plan.choirId);
  if(!row||row.revision!==plan.revision||sha(row.state)!==plan.stateHash)throw Error('Данные изменились после анализа: требуется новый план');
  const state=JSON.parse(row.state),fresh=planMembershipHistory(state,plan.rule);
  if(JSON.stringify(fresh.changes)!==JSON.stringify(plan.changes))throw Error('План не соответствует алгоритму');
  if(!plan.changes.length){db.exec('ROLLBACK');console.log('Изменений нет');process.exit(0);}
  for(const change of plan.changes)state.members.find(m=>m.id===change.memberId).history=change.after;
  state.audit=[...(state.audit||[]),{at:new Date().toISOString(),actor:'archive-reconciliation',type:'membershipHistory',rule:plan.rule,memberCount:plan.changes.length}].slice(-500);
  const result=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').run(JSON.stringify(state),plan.choirId,plan.revision);
  if(result.changes!==1)throw Error('Конфликт версии');
  db.exec('COMMIT');console.log(JSON.stringify({applied:true,members:plan.changes.length,revision:plan.revision+1}));
 }catch(e){db.exec('ROLLBACK');throw e;}
}else throw Error('plan snapshot.json plan.json asOf [minDays minMeetings] | apply plan.json database.sqlite');
