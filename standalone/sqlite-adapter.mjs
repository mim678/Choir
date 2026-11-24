// D1-compatible adapter. A batch must finish synchronously inside the SQLite
// transaction so concurrent HTTP requests cannot interleave statements.
export function sqliteAdapter(db){return {
 async batch(statements){
  db.exec('BEGIN IMMEDIATE');
  try{const results=statements.map(statement=>statement.runSync());db.exec('COMMIT');return results}
  catch(error){db.exec('ROLLBACK');throw error}
 },
 prepare(sql){let args=[];const runSync=()=>({meta:{changes:db.prepare(sql).run(...args).changes}});
  const statement={bind(...values){args=values;return statement},async first(){return db.prepare(sql).get(...args)||null},async all(){return {results:db.prepare(sql).all(...args)}},runSync,async run(){return runSync()}};
  return statement;
 }
}}
