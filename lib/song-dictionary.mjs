import {songTitles,songIdentity} from './repertoire.mjs';
import {formatSongTitle} from './song-title-format.mjs';

// Historical choir dictionaries belong to their owner. Helpers' private dictionaries
// must never be exposed just because they have access to the same choir.
export async function accountSongTitles(db,userId){
 const own=await db.prepare('SELECT titles FROM song_dictionaries WHERE user_id=?').bind(userId).first();
 const rows=await db.prepare("SELECT json_extract(state,'$.repertoire') AS repertoire FROM choirs WHERE owner=?").bind(userId).all();
 return songTitles({titles:[...(own?JSON.parse(own.titles):[]),...rows.results.flatMap(row=>songTitles(row.repertoire?JSON.parse(row.repertoire):undefined))]});
}

export function savedSongTitles(command,next){
 if(command.type==='repertoireTitleRename')return [formatSongTitle(command.payload.title.trim()).replace(/\s+/g,' ')];
 if(command.type==='repertoireSave')return songTitles({meetings:[command.payload.meeting]});
 if(command.type==='import')return songTitles({titles:command.payload.data.repertoire?.titles,meetings:next.repertoire?.meetings});
 if(command.type==='repertoireImport')return songTitles(next.repertoire);
 return [];
}

// The choir update and dictionary append run in one database batch/transaction.
// The guard prevents a failed optimistic revision check from teaching any titles.
export function rememberSongTitles(db,userId,titles,choirId,revision,serializedState,replaced=[]){
 return db.prepare(`INSERT INTO song_dictionaries(user_id,titles)
 SELECT ?,? WHERE EXISTS(SELECT 1 FROM choirs WHERE id=? AND revision=? AND state=?)
 ON CONFLICT(user_id) DO UPDATE SET titles=(
  SELECT json_group_array(value) FROM (
   SELECT value FROM json_each(song_dictionaries.titles) WHERE value NOT IN (SELECT value FROM json_each(?))
   UNION SELECT value FROM json_each(excluded.titles)
  )
 )`).bind(userId,JSON.stringify(titles),choirId,revision,serializedState,JSON.stringify(replaced));
}

export async function replacedSongTitles(db,userId,command){
 if(command.type!=='repertoireTitleRename')return [];
 const row=await db.prepare('SELECT titles FROM song_dictionaries WHERE user_id=?').bind(userId).first();
 const keys=[songIdentity(command.payload.before),songIdentity(command.payload.title)];
 return row?JSON.parse(row.titles).filter(t=>keys.includes(songIdentity(t))):[];
}
