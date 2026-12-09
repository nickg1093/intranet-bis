const CACHE_NAME = 'intranet-nav-v147';
const STATIC_ASSETS = [
  '/login.html',
  '/legal.html',
  '/css/app.css',
  '/css/unified-ui.css',
  '/js/login.js',
  '/js/password-controls.js',
  '/js/theme-init.js',
  '/js/app-update.js',
  '/js/app-update-core.js',
  '/js/ui-feedback.js',
  '/js/form-validation-ui.js?v=1',
  '/css/unified-ui.css?v=31',
  '/js/guide-login.js?v=4',
  '/js/guide-ui.js?v=8',
  '/js/guide-catalog.js?v=7',
  '/js/detail-dialog.js?v=2',
  '/icons/sprite.svg',
  '/icons/app-icon.svg?v=3',
  '/icons/favicon-32.png?v=3',
  '/icons/apple-touch-icon.png?v=3',
  '/icons/app-icon-192.png?v=3',
  '/icons/app-icon-512.png?v=3',
  '/icons/app-icon-maskable-512.png?v=3',
  '/manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );

});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(key => {
        if (key.startsWith('intranet-nav-') && key !== CACHE_NAME) return caches.delete(key);
      })
    ))
  );
  event.waitUntil(self.clients.claim());
});

// L'utente approva l'attivazione: nessuna navigazione forzata nelle altre schede.
self.addEventListener('message', event => {
  if (event.data?.type === 'ALI_UTILITY_ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // I documenti autenticati e tutte le API richiedono sempre il server.
  // Il service worker conserva solo l'interfaccia pubblica del login.
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin ||
      !(url.pathname === '/login.html' || url.pathname === '/legal.html' || url.pathname === '/js/login.js' || url.pathname === '/js/password-controls.js' || url.pathname === '/js/theme-init.js' || ['/js/app-update.js','/js/app-update-core.js','/js/ui-feedback.js','/js/form-validation-ui.js','/js/guide-login.js','/js/guide-ui.js','/js/guide-catalog.js','/js/detail-dialog.js'].includes(url.pathname) ||
        (url.pathname === '/css/app.css' || url.pathname === '/css/unified-ui.css') || url.pathname.startsWith('/icons/') ||
        url.pathname === '/manifest.webmanifest')) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
