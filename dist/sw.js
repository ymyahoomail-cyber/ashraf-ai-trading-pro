// App shell only. Market data and the /api/ server are never cached.
const CACHE = 'ashraf-8fcbd60558';
const FILES = ["./","chunk-3RNHDNP5.js","chunk-5AAWDIPU.js","chunk-C5FNHAYI.js","chunk-DRGGXVQO.js","chunk-FB7ZW2PG.js","chunk-FKTT6IGQ.js","chunk-HDI23CEM.js","chunk-M4D2FLA4.js","chunk-Q7SGHH6E.js","chunk-TDCKZZED.js","icon-192.png","icon-512.png","icon.svg","index.html","main-QCCHCZBU.js","manifest.webmanifest","scan.worker-6N3QZKUW.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
// A new version waits until the user taps "Update", so a running session is never broken.
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('ashraf-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(e.request.mode === 'navigate' ? './' : e.request)) || fetch(e.request)));
});
