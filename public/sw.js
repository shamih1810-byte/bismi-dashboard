const STATIC_CACHE = 'bm-static-v9';
const NETWORK_FIRST_ASSETS = [
  '/manifest.webmanifest',
  '/app.js',
  '/scanner.js',
  '/warranty.js',
  '/billing.js',
  '/reports.js',
  '/import.js',
  '/shop.js',
];
const PUBLIC_ASSETS = [
  '/manifest.webmanifest',
  '/assets/bismillah-logo.jpg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/vendor/zxing.min.js',
  '/vendor/jsbarcode.min.js',
  '/vendor/write-excel-file.min.js',
  '/app.js',
  '/scanner.js',
  '/warranty.js',
  '/billing.js',
  '/reports.js',
  '/import.js',
  '/shop.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PUBLIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API responses, auth checks, or HTML document navigations.
  if (url.pathname.startsWith('/api/') || request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Always fetch app scripts Network-First so browsers/PWAs never run stale client JS after deploys.
  if (NETWORK_FIRST_ASSETS.includes(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Only serve known public static shell assets from cache.
  if (PUBLIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
            }
            return res;
          })
      )
    );
  }
});
