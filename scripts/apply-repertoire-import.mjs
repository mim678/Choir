// Local maintenance: dry run first, then an explicit revision + state SHA guard.
// Usage: node scripts/apply-repertoire-import.mjs DB CHOIR_ID BUNDLE [--apply REV SHA BACKUP]
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {applyCommand} from '../lib/domain.mjs';
const [file,choir,bundlePath,mode,revision,expectedSha,backup]=process.argv.slice(2);
if(!file||!choir||!bundlePath||mode&&mode!=='--apply')throw Error('Expected DB CHOIR_ID BUNDLE [--apply REV SHA BACKUP]');
process.umask(0o077);
const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
const sha=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const source=JSON.parse(readFileSync(bundlePath,'utf8'));
const baseline=s=>{const {repertoire,applied,audit,...rest}=s;return sha(rest)};
function plan(){const row=db.prepare('SELECT * FROM choirs WHERE id=?').get(choir);if(!row)throw Error('Choir not found');const state=JSON.parse(row.state);const next=applyCommand(state,{id:'repertoire-import:'+source.sourceId,type:'repertoireImport',payload:{data:source}},'owner-request-1637',true);if(baseline(state)!==baseline(next))throw Error('Attendance or settings changed');if(next.repertoire.meetings.length!==(state.repertoire?.meetings.length||0)+source.meetings.length)throw Error('Unexpected imported count');return {row,state,next}}
const preview=plan();
if(mode==='--apply'){
 if(!/^\d+$/.test(revision||'')||!/^[0-9a-f]{64}$/.test(expectedSha||'')||!backup?.endsWith('.sqlite')||existsSync(backup))throw Error('Expected revision, state SHA and a new .sqlite backup path');
 if(preview.row.revision!==Number(revision)||sha(preview.row.state)!==expectedSha)throw Error('Stale plan, run dry-run again');
 db.prepare('VACUUM INTO ?').run(backup);
 db.exec('BEGIN IMMEDIATE');
 try{const p=plan();if(p.row.revision!==Number(revision)||sha(p.row.state)!==expectedSha)throw Error('Concurrent change, run dry-run again');const result=db.prepare('UPDATE choirs SET state=?,revision=revision+1 WHERE id=? AND revision=?').run(JSON.stringify(p.next),choir,p.row.revision);if(result.changes!==1)throw Error('Update did not affect exactly one choir');db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 const after=db.prepare('SELECT state,revision FROM choirs WHERE id=?').get(choir),state=JSON.parse(after.state);
 if(baseline(state)!==baseline(preview.state))throw Error('Post-import baseline mismatch');
 console.log(JSON.stringify({applied:true,revision:after.revision,backup,baseline:baseline(state),meetings:state.repertoire.meetings.length,works:state.repertoire.meetings.reduce((n,m)=>n+m.items.length,0),quickCheck:db.prepare('PRAGMA quick_check').get()}));
}else console.log(JSON.stringify({applied:false,choir,revision:preview.row.revision,sha:sha(preview.row.state),baseline:baseline(preview.state),meetingsBefore:preview.state.repertoire?.meetings.length||0,meetingsAdded:source.meetings.length,worksAdded:source.meetings.reduce((n,m)=>n+m.items.length,0),bytes:Buffer.byteLength(JSON.stringify(preview.next))}));
db.close();
