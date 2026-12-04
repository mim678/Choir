import {withEntryDecisions} from './offline-outbox.mjs';

// The page retains its original durable journal until it has the server snapshot.
// A service worker cannot read localStorage. IndexedDB makes the same commands
// and their acknowledgements available while every application window is closed.
export const backgroundTag = 'choir-send-changes';
const storeName = 'commands';
let opening;

function openJournal() {
 if (!opening) {
  opening = new Promise((resolve, reject) => {
   const request = indexedDB.open('choir-background-outbox', 1);
   request.onupgradeneeded = () => request.result.createObjectStore(storeName);
   request.onsuccess = () => {
    const db = request.result;
    db.onversionchange = () => { db.close(); opening = undefined; };
    resolve(db);
   };
   request.onerror = () => reject(request.error);
  }).catch(error => { opening = undefined; throw error; });
 }
 return opening;
}

async function transaction(mode, operation) {
 const db = await openJournal();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(storeName, mode);
  const request = operation(tx.objectStore(storeName));
  tx.oncomplete = () => resolve(request?.result);
  tx.onabort = () => reject(tx.error || Error('Background journal unavailable'));
 });
}

const canSchedule = () => typeof ServiceWorkerRegistration !== 'undefined' &&
 'sync' in ServiceWorkerRegistration.prototype && !!navigator.locks && !!navigator.serviceWorker;

export async function queueBackgroundEntry(user, item) {
 if (!canSchedule()) return;
 try {
  const key = [user, item.command.id];
  await transaction('readwrite', store => {
   const read = store.get(key);
   read.onsuccess = () => {
    if (read.result?.delivered) return;
    const attemptedRevision = read.result?.item?.attemptedRevision ?? item.attemptedRevision;
    store.put({item:{...item, attemptedRevision}}, key);
    // The user's choice for consecutive edits is one transaction. A worker
    // waking after the window closes must see the same choices as the page.
    for (const following of item.followingDecisions || []) {
     const childKey = [user, following.id], child = store.get(childKey);
     child.onsuccess = () => {
      if (child.result?.item && !child.result.delivered) {
       store.put({item:withEntryDecisions(child.result.item, following.decisions)}, childKey);
      }
     };
    }
   };
  });
  // Activation can be deferred by an existing installation. Saving must not
  // depend on a worker becoming active or on the browser granting background time.
  const reg = await navigator.serviceWorker.getRegistration();
  if (reg?.active) await reg.sync.register(backgroundTag);
  else void navigator.serviceWorker.ready.then(active => active.sync.register(backgroundTag)).catch(() => {});
 } catch { /* The foreground journal is already durable. */ }
}

export async function forgetBackgroundEntry(user, id) {
 if (!canSchedule()) return;
 try { await transaction('readwrite', store => store.delete([user, id])); } catch {}
}

export function readBackgroundEntry(user, id) {
 return transaction('readonly', store => store.get([user, id]));
}

export async function pendingBackgroundEntries(user) {
 const records = await transaction('readonly', store => store.getAll(IDBKeyRange.bound([user], [user, []])));
 return records.filter(row => !row.delivered).map(row => row.item)
  .sort((a, b) => a.order - b.order || a.command.id.localeCompare(b.command.id));
}

export function acknowledgeBackgroundEntry(user, id) {
 return transaction('readwrite', store => store.put({delivered:true}, [user, id]));
}

export function recordBackgroundAttempt(user, item, revision) {
 return transaction('readwrite', store => store.put({item:{...item, attemptedRevision:revision}}, [user, item.command.id]));
}
