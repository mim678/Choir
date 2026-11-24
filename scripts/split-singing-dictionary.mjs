// One-time repair of the dictionary shared by release 1724. Requires a snapshot
// from before that release: pre-existing repertoire names must never be removed.
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {singingTitles,singingKey} from '../lib/common-singing.mjs';
import {songTitles} from '../lib/repertoire.mjs';

export function splitSingingDictionary(db,baseline,{apply=false}={}){
 const old=new Map(baseline.prepare('SELECT * FROM song_dictionaries').all().map(r=>[r.user_id,JSON.parse(r.titles)]));
 const result=[];
 db.exec('BEGIN IMMEDIATE');
 try{
  const choirs=db.prepare('SELECT * FROM choirs').all(),dictionaries=db.prepare('SELECT * FROM song_dictionaries').all();
  for(const owner of new Set(choirs.map(r=>r.owner))){
   const states=choirs.filter(r=>r.owner===owner).map(r=>JSON.parse(r.state));
   const singing=singingTitles({days:states.flatMap(s=>s.singing?.days||[])});
   const singingKeys=new Set(singing.map(singingKey));
   const protectedKeys=new Set([...(old.get(owner)||[]),...states.flatMap(s=>songTitles(s.repertoire))].map(singingKey));
   const current=dictionaries.find(r=>r.user_id===owner);
   const titles=current?JSON.parse(current.titles):[];
   const moved=titles.filter(t=>singingKeys.has(singingKey(t))&&!protectedKeys.has(singingKey(t)));
   if(apply){
    if(singing.length)db.prepare(`INSERT INTO singing_dictionaries(user_id,titles) VALUES(?,?)
     ON CONFLICT(user_id) DO UPDATE SET titles=(SELECT json_group_array(value) FROM (
      SELECT value FROM json_each(singing_dictionaries.titles) UNION SELECT value FROM json_each(excluded.titles)
     ))`).run(owner,JSON.stringify(singing));
    if(moved.length)db.prepare('UPDATE song_dictionaries SET titles=? WHERE user_id=?').run(JSON.stringify(titles.filter(t=>!moved.includes(t))),owner);
   }
   result.push({historicalSinging:singing.length,moved:moved.length,retained:titles.length-moved.length});
  }
  // This repair only touches the two dictionaries; state and revisions stay exact.
  if(JSON.stringify(db.prepare('SELECT * FROM choirs').all())!==JSON.stringify(choirs))throw Error('Choir data changed');
  db.exec('COMMIT');return result;
 }catch(error){db.exec('ROLLBACK');throw error}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,snapshot,flag]=process.argv.slice(2);
 if(!file||!snapshot||file===snapshot||flag&&!['--apply'].includes(flag))throw Error('Usage: split-singing-dictionary.mjs DB PRE_1724_BACKUP [--apply]');
 const db=new DatabaseSync(file),baseline=new DatabaseSync(snapshot,{readOnly:true});
 try{db.exec('PRAGMA busy_timeout=5000');console.log(JSON.stringify({applied:flag==='--apply',accounts:splitSingingDictionary(db,baseline,{apply:flag==='--apply'})}));}
 finally{db.close();baseline.close()}
}
