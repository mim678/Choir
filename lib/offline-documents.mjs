// Account-scoped server snapshots. The pending command journal is stored separately.
const storeName = 'documents';
const legacyKey = (user, id) => 'choir:doc:' + user + ':' + id;
let database;

function openDatabase() {
 if (!database) {
  database = new Promise((resolve, reject) => {
   const request = indexedDB.open('choir-offline', 1);
   request.onupgradeneeded = () => request.result.createObjectStore(storeName);
   request.onsuccess = () => {
    const db = request.result;
    db.onversionchange = () => { db.close(); database = undefined; };
    resolve(db);
   };
   request.onerror = () => reject(request.error);
  }).catch(error => { database = undefined; throw error; });
 }
 return database;
}

async function transaction(mode, operation) {
 const db = await openDatabase();
 return new Promise((resolve, reject) => {
  const tx = db.transaction(storeName, mode);
  const request = operation(tx.objectStore(storeName));
  tx.oncomplete = () => resolve(request?.result);
  tx.onabort = () => reject(tx.error || new Error('Offline storage unavailable'));
 });
}

function legacyDocument(user, id) {
 try { return JSON.parse(localStorage.getItem(legacyKey(user, id))); } catch { return null; }
}

export async function readOwnerDocument(user, id) {
 const legacy = legacyDocument(user, id);
 let stored;
 try { stored = await transaction('readonly', store => store.get([user, id])); } catch {}
 const newest = legacy && (!stored || legacy.revision > stored.revision) ? legacy : stored;
 return newest?.id === id && newest.owner === true ? newest : null;
}

export async function writeOwnerDocument(user, doc) {
 if (!user || doc?.owner !== true) return;
 const key = [user, doc.id], snapshot = {...doc, offlineBase:true};
 try {
  await transaction('readwrite', store => {
   const previous = store.get(key);
   previous.onsuccess = () => {
    if (!previous.result || previous.result.revision <= doc.revision) store.put(snapshot, key);
   };
  });
 } catch {
  const previous = legacyDocument(user, doc.id);
  if (!previous || previous.revision <= doc.revision) localStorage.setItem(legacyKey(user, doc.id), JSON.stringify(snapshot));
  window.dispatchEvent(new Event('choir-offline-copy'));
  return;
 }
 const legacy = legacyDocument(user, doc.id);
 if (legacy && legacy.revision <= doc.revision) localStorage.removeItem(legacyKey(user, doc.id));
 window.dispatchEvent(new Event('choir-offline-copy'));
}

export async function listOwnerDocumentIds(user) {
 const prefix = legacyKey(user, '');
 const ids = Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length));
 try {
  const keys = await transaction('readonly', store => store.getAllKeys(IDBKeyRange.bound([user], [user, []])));
  ids.push(...keys.map(key => key[1]));
 } catch {}
 return [...new Set(ids)];
}

export async function removeOwnerDocument(user, id) {
 localStorage.removeItem(legacyKey(user, id));
 if (typeof indexedDB !== 'undefined') await transaction('readwrite', store => store.delete([user, id]));
}

export async function clearOwnerDocuments() {
 if (typeof indexedDB !== 'undefined') await transaction('readwrite', store => store.clear());
}
