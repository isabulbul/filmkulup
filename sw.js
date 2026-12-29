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

self.addEventListener('push', e => {
  let v = {};
  try { v = e.data.json(); } catch { /* boş bildirim */ }
  // iOS her gelende görünür bildirim ister, bu yüzden uygulama açıkken de gösterilir.
  e.waitUntil(self.registration.showNotification(v.baslik || 'Film Kulübü', {
    body: v.govde || 'Yeni bir gelişme var.',
    icon: 'ikonlar/ikon-192.png',
    tag: (v.tur || 'genel') + (v.kulup > 1 ? '-' + v.kulup : ''),          // aynı türden eski bildirimin yerine geçer, birikmez
    renotify: true,
    data: { sayfa: v.sayfa || 'hafta', kulup: v.kulup }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const { sayfa = 'hafta', kulup } = e.notification.data || {};
  e.waitUntil((async () => {
    const acik = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const p = acik.find(c => c.url.startsWith(self.registration.scope));
    if (p) { await p.focus(); p.postMessage({ sayfa, kulup }); return; }
    await self.clients.openWindow(self.registration.scope + (kulup > 1 ? '?k=' + kulup : '') + '#' + sayfa);
  })());
});
