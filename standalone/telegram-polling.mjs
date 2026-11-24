import {setTimeout as sleep} from 'node:timers/promises';
// A single app process owns the bot's getUpdates stream. The cursor survives restarts.
export async function pollTelegram({db, call, processUpdate, running = () => true, wait = sleep, progress = () => {}}) {
 db.exec(`CREATE TABLE IF NOT EXISTS telegram_delivery (
  id INTEGER PRIMARY KEY CHECK(id=1), next_update INTEGER NOT NULL DEFAULT 0,
  last_success INTEGER, last_error TEXT);
 INSERT OR IGNORE INTO telegram_delivery(id) VALUES(1);`);
 let checked = false, failures = 0;
 while(running()) {
  progress();
  try {
   if(!checked) {
    const info=await call('getWebhookInfo');
    if(info.url)throw new Error('Webhook is still configured; run telegram-configure --apply');
    checked=true;
   }
   const {next_update:offset}=db.prepare('SELECT next_update FROM telegram_delivery WHERE id=1').get();
   const updates=await call('getUpdates',{offset,timeout:25,limit:20,allowed_updates:['message','callback_query']});
   if(!Array.isArray(updates))throw new Error('Invalid Telegram update response');
   for(const update of updates) {
    if(!Number.isSafeInteger(update.update_id)||update.update_id<offset)continue;
    await processUpdate(update);
    db.prepare('UPDATE telegram_delivery SET next_update=max(next_update,?) WHERE id=1').run(update.update_id+1);
    progress(true);
   }
   db.prepare('UPDATE telegram_delivery SET last_success=?,last_error=NULL WHERE id=1').run(Date.now());
   progress(true);
   if(failures)console.log('Telegram polling recovered');failures=0;
  } catch(error) {
   progress();
   const message=error.apiCode===409?'Telegram polling conflict (another consumer or webhook)':String(error.message).slice(0,180);
   db.prepare('UPDATE telegram_delivery SET last_error=? WHERE id=1').run(message);
   if(!failures)console.error(message);
   failures++;checked=false;
   if(running())await wait(Math.min(30000,2000*2**Math.min(failures-1,4)));
  }
 }
}
