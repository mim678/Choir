const CACHE='choir-shell-v3';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/','/icon.svg','/manifest.webmanifest','/icon-192.png','/icon-512.png'])).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('choir-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const r=event.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/')||u.pathname.startsWith('/auth/')||['/signin-with-chatgpt','/signout-with-chatgpt','/callback'].includes(u.pathname))return;
 if(r.mode==='navigate'){if(u.searchParams.has('share')||u.searchParams.has('invite'))return;event.respondWith(fetch(r).then(res=>{if(res.ok&&!res.redirected){const copy=res.clone();caches.open(CACHE).then(c=>c.put('/',copy));}return res;}).catch(()=>caches.match('/')));return;}
 if(/\.(js|css|png|svg|woff2)$/.test(u.pathname))event.respondWith(caches.match(r).then(hit=>hit||fetch(r).then(res=>{if(res.ok){const clone=res.clone();caches.open(CACHE).then(c=>c.put(r,clone));}return res;})));
});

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
