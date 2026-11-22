const CACHE_NAME = 'intranet-nav-v44';
const STATIC_ASSETS = [
  '/login.html',
  '/legal.html',
  '/css/app.css',
  '/css/unified-ui.css',
  '/js/login.js',
  '/js/password-controls.js',
  '/js/theme-init.js',
  '/icons/sprite.svg',
  '/icons/app-icon.svg',
  '/manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(key => {
        if (key !== CACHE_NAME) return caches.delete(key);
      })
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // I documenti autenticati e tutte le API richiedono sempre il server.
  // Il service worker conserva solo l'interfaccia pubblica del login.
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin ||
      !(url.pathname === '/login.html' || url.pathname === '/legal.html' || url.pathname === '/js/login.js' || url.pathname === '/js/password-controls.js' || url.pathname === '/js/theme-init.js' ||
        (url.pathname === '/css/app.css' || url.pathname === '/css/unified-ui.css') || url.pathname.startsWith('/icons/') ||
        url.pathname === '/manifest.webmanifest')) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});


// Notifiche Web Push, adattate dalla PWA TPL-Venezia.
// Mostrare sempre la notifica (Apple richiede userVisibleOnly).
// Se l'Intranet è in primo piano, notificare in modo silenzioso
// e aggiornare il centro notifiche in-app.
self.addEventListener('push', event=>{
  let data={};
  try{data=event.data?.json()||{};}catch{data={};}
  event.waitUntil((async()=>{
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const focused=clients.some(c=>c.visibilityState==='visible'&&c.focused);
    const url=new URL(typeof data.url==='string'?data.url:'/',self.location.origin);
    const safe=url.origin===self.location.origin
      ? url.pathname+url.search : '/';
    await self.registration.showNotification('Intranet Navigazione',{
      body:typeof data.body==='string'?data.body.slice(0,180):'Hai una nuova notifica.',
      tag:typeof data.tag==='string'?data.tag.slice(0,90):'intranet',
      silent:focused,renotify:!focused,
      icon:'/icons/app-icon.svg',
      lang:'it',dir:'ltr',
      data:{url:safe,id:Number(data.notificationId)||null}
    });
    for(const client of clients)client.postMessage({type:'intranet-push'});
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const raw=event.notification.data?.url||'/';
  event.waitUntil((async()=>{
    const url=new URL(raw,self.location.origin);
    if(url.origin!==self.location.origin)return;
    const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const client=clients.find(c=>new URL(c.url).origin===self.location.origin);
    if(client){
      await client.focus();
      client.postMessage({type:'intranet-notification-open',url:url.href});
    }else await self.clients.openWindow(url.href);
  })());
});
const b64ToBytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+
  '='.repeat((4-s.length%4)%4)),ch=>ch.charCodeAt(0));
self.addEventListener('pushsubscriptionchange',event=>{
  event.waitUntil((async()=>{
    const response=await fetch('/api/notifications/settings',{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)return;
    const settings=await response.json();
    if(!settings.push?.enabled)return;
    let sub=event.newSubscription;
    if(!sub)sub=await self.registration.pushManager.subscribe({
      userVisibleOnly:true,applicationServerKey:b64ToBytes(settings.push.key)});
    if(!sub)return;
    const registered=await fetch('/api/notifications/push/subscription',{
      method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(sub.toJSON())});
    if(!registered.ok)return;
    if(event.oldSubscription?.endpoint)await fetch('/api/notifications/push/subscription',{
      method:'DELETE',credentials:'same-origin',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({endpoint:event.oldSubscription.endpoint})});
  })().catch(()=>{}));
});
