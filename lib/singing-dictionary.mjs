import {singingTitles,singingServiceId} from './common-singing.mjs';

// Common singing has its own private memory. Only volume 1 is a shared reference;
// choir repertoire titles and other collections never feed this dictionary.
export async function accountSingingTitles(db,userId){
 const own=await db.prepare('SELECT titles FROM singing_dictionaries WHERE user_id=?').bind(userId).first();
 const rows=await db.prepare("SELECT json_extract(state,'$.singing') AS singing FROM choirs WHERE owner=?").bind(userId).all();
 const titles=[...(own?JSON.parse(own.titles):[]),...rows.results.flatMap(row=>singingTitles(row.singing?JSON.parse(row.singing):undefined))];
 return singingTitles({days:[{items:titles.map(value=>({value}))}]});
}

export function savedSingingTitles(command,next){
 if(command.type==='singingSave')return singingTitles({days:next.singing.days.filter(day=>singingServiceId(day)===singingServiceId(command.payload.day))});
 if(command.type==='import')return singingTitles(next.singing);
 return [];
}

// Participate in the same transaction and optimistic revision guard as the state.
export function rememberSingingTitles(db,userId,titles,choirId,revision,serializedState){
 return db.prepare(`INSERT INTO singing_dictionaries(user_id,titles)
 SELECT ?,? WHERE EXISTS(SELECT 1 FROM choirs WHERE id=? AND revision=? AND state=?)
 ON CONFLICT(user_id) DO UPDATE SET titles=(
  SELECT json_group_array(value) FROM (
   SELECT value FROM json_each(singing_dictionaries.titles)
   UNION SELECT value FROM json_each(excluded.titles)
  )
 )`).bind(userId,JSON.stringify(titles),choirId,revision,serializedState);
}
