// Önce ağ, olmazsa son kopya: yeni sürüm hemen görünür, bağlantı yokken kabuk yine açılır.
const DEPO = 'film-kulubu';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin || r.url.includes('surum.json')) return;
  e.respondWith(
    fetch(r, { cache: 'no-cache' }).then(y => {
      if (y.ok) { const k = y.clone(); e.waitUntil(caches.open(DEPO).then(d => d.put(r.url.split(/[?#]/)[0], k))); }
      return y;
    }).catch(async () => (await caches.match(r, { ignoreSearch: true })) || Response.error())
  );
});
