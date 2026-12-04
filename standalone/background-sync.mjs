import {acknowledgeBackgroundEntry, backgroundTag, pendingBackgroundEntries, readBackgroundEntry, recordBackgroundAttempt} from '../lib/background-outbox.mjs';
import {outboxPrefix, prepareEntry} from '../lib/offline-outbox.mjs';

async function api(path, user, command) {
 const headers = user ? {'X-Choir-Account':user} : {};
 if (command) headers['Content-Type'] = 'application/json';
 const response = await fetch('/api/' + path, {
  method:command ? 'POST' : 'GET', headers, credentials:'same-origin', cache:'no-store',
  body:command ? JSON.stringify(command) : undefined, signal:AbortSignal.timeout(15000)
 });
 if (!response.ok) throw Object.assign(Error('Background request failed'), {status:response.status});
 return response.json();
}

async function flushBackgroundJournal() {
 if (!navigator.locks) return;
 let user;
 try { user = (await api('me')).id; }
 catch (error) { if (error.status === 401) return; throw error; }
 if (!user) return;
 const paused = new Set();
 let wakeClients = false, retry;
 for (const queued of await pendingBackgroundEntries(user)) {
  const choirId = queued.choirId, id = queued.command.id;
  if (paused.has(choirId)) continue;
  try {
   await navigator.locks.request(outboxPrefix(user) + choirId, async () => {
    const record = await readBackgroundEntry(user, id);
    if (!record || record.delivered) return;
    if (record.item.unavailable) return;
    if (record.item.conflict) { paused.add(choirId); return; }
    const path = 'choirs/' + encodeURIComponent(choirId);
    const fresh = await api(path, user);
    if (!fresh.owner) { paused.add(choirId); return; }
    const {command} = prepareEntry(record.item, fresh, user);
    if (command && !fresh.state.applied.includes(id)) {
     if (!Number.isSafeInteger(record.item.attemptedRevision)) {
      await recordBackgroundAttempt(user, record.item, fresh.revision);
     }
     await api(path + '/command', user, {...command, revision:fresh.revision});
    }
    await acknowledgeBackgroundEntry(user, id);
    wakeClients = true;
   });
  } catch (error) {
   paused.add(choirId);
   if (error.status === 401) break;
   if (error.conflict) wakeClients = true;
   // Conflicts and revoked access are handled by the next authenticated UI.
   // A concurrent CAS failure or temporary outage asks the browser to retry.
   if (!error.status || error.status >= 500 || error.status === 408 || error.status === 429 ||
       error.status === 409 && !error.conflict) retry = error;
  }
 }
 if (wakeClients) {
  for (const client of await self.clients.matchAll({type:'window'})) client.postMessage({type:'CHOIR_OUTBOX_WAKE'});
 }
 if (retry) throw retry;
}

self.addEventListener('sync', event => {
 if (event.tag === backgroundTag) event.waitUntil(flushBackgroundJournal());
});
