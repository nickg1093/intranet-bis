const CACHE_NAME = 'intranet-nav-v46';
const STATIC_ASSETS = [
  '/login.html',
  '/legal.html',
  '/css/app.css',
  '/css/unified-ui.css',
  '/js/login.js',
  '/js/password-controls.js',
  '/js/theme-init.js',
  '/icons/sprite.svg',
  '/icons/app-icon.svg?v=2',
  '/icons/favicon-32.png?v=2',
  '/icons/apple-touch-icon.png?v=2',
  '/icons/app-icon-192.png?v=2',
  '/icons/app-icon-512.png?v=2',
  '/icons/app-icon-maskable-512.png?v=2',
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
