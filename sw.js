// App shell only. Market data and the /api/ server are never cached.
const CACHE = 'ashraf-68707d8006';
const FILES = ["./","chunk-2F4IFKB7.js","chunk-3RNHDNP5.js","chunk-5AAWDIPU.js","chunk-7PRVZCXL.js","chunk-7SLAWOBN.js","chunk-GXDGJSFO.js","chunk-LHD6GYMH.js","chunk-TAWOH67B.js","chunk-UQ5ZBUY2.js","chunk-VCVY7S4C.js","chunk-VZTC7SLK.js","chunk-ZKO2O6JM.js","icon-192.png","icon-512.png","icon.svg","index.html","main-UF65ECCE.js","manifest.webmanifest","scan.worker-6N3QZKUW.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
// A new version waits until the user taps "Update", so a running session is never broken.
self.addEventListener('message', e => { if (e.data === 'activate') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('ashraf-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  e.respondWith(caches.open(CACHE).then(async c => (await c.match(e.request.mode === 'navigate' ? './' : e.request)) || fetch(e.request)));
});
