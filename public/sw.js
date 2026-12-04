// The production build embeds its static, account-independent HTML and asset digests here.
// Development uses the notification handlers without storing dev-server responses.
const release = null /* OFFLINE_RELEASE */;
const cacheName = release && 'choir-shell-' + release.version;

if (release) {
  self.addEventListener('install', event => {
    event.waitUntil((async () => {
      const cache = await caches.open(cacheName);
      // addAll is atomic. A missing chunk or a fallback HTML response fails integrity
      // verification and leaves the previous complete release in control.
      await cache.addAll(Object.keys(release.assets).map(assetRequest));
    })());
  });

  self.addEventListener('activate', event => {
    event.waitUntil((async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith('choir-shell-') && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })());
  });

  self.addEventListener('message', event => {
    const reply = event.ports[0];
    if (!reply || (event.data?.type ?? event.data) !== 'CHOIR_OFFLINE_READY') return;
    event.waitUntil((async () => {
      try {
        const cache = await caches.open(cacheName);
        const stored = new Set((await cache.keys()).map(request => new URL(request.url).pathname));
        const missing = Object.keys(release.assets).filter(path => !stored.has(path));
        if (missing.length) await cache.addAll(missing.map(assetRequest));
        reply.postMessage(true);
      } catch {
        reply.postMessage(false);
      }
    })());
  });

  self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
      // Only a private app launch may use the static offline shell. Auth callbacks,
      // invitation and public report URLs must always check the server.
      if (url.pathname !== '/' || [...url.searchParams.keys()].some(key =>
        !['choir', 'tab', 'import', 'support'].includes(key))) return;
      event.respondWith(networkOrFallback(request, () => new Response(release.html, {
        headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store'}
      })));
    } else if (url.pathname === '/manifest.webmanifest') {
      event.respondWith(networkOrFallback(request, () => new Response(release.manifest, {
        headers: {'Content-Type': 'application/manifest+json'}
      })));
    } else if (!url.search && Object.hasOwn(release.assets, url.pathname)) {
      event.respondWith((async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(url.pathname)) || fetch(request);
      })());
    }
  });
}

function assetRequest(path) {
  return new Request(path, {integrity: release.assets[path], cache: 'reload', credentials: 'omit', redirect: 'error'});
}

async function networkOrFallback(request, fallback) {
  let timeout;
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise(resolve => {timeout = setTimeout(() => resolve(null), 4500);})
    ]);
    if (!response || response.status >= 500 && response.status < 600) return fallback();
    return response;
  } catch {
    return fallback();
  } finally {
    clearTimeout(timeout);
  }
}

self.addEventListener('push',event=>{
 // No message text or attachments are exposed on a shared device's lock screen.
 let language='ru';try{const data=event.data?.json();if(['ru','en','de'].includes(data?.language))language=data.language;}catch{}
 const copy={ru:['Поддержка «Созвучия»','Вам ответили. Откройте чат поддержки.'],en:['Sozvuchie support','You have a reply. Open the support chat.'],de:['Sozvuchie-Support','Sie haben eine Antwort erhalten. Öffnen Sie den Support-Chat.']}[language];
 event.waitUntil(self.registration.showNotification(copy[0],{
  body:copy[1],icon:'/icon-192.png',badge:'/icon-192.png',tag:'choir-support',data:{url:'/?support=1'}
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
  const target=clients.find(c=>new URL(c.url).origin===self.location.origin&&!new URL(c.url).searchParams.has('share')&&!new URL(c.url).pathname.startsWith('/auth/'));
  if(target){await target.focus();target.postMessage({type:'CHOIR_SUPPORT_OPEN'});return;}
  return self.clients.openWindow('/?support=1');
 }));
});
