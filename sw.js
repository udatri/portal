/* Service worker minimal: dibutuhkan agar portal dapat dipasang sebagai aplikasi (PWA).
   Semua permintaan tetap langsung ke jaringan, sehingga data/login selalu terbaru. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request));
});
