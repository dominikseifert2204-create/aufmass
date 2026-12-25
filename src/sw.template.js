// Offline-Betrieb: speichert nur die App selbst, niemals Fotos oder Maße.
// FILES und VERSION setzt der Build ein (siehe vite.config.ts).
const FILES = /*FILES*/ [];
const PREFIX = 'aufmass-app-';
const CACHE = PREFIX + '/*VERSION*/';

self.addEventListener('install', (e) => {
  // Mit Prüfsummen: eine Mischung aus alter und neuer Version wird nie gespeichert.
  const requests = FILES.map(([url, integrity]) => new Request(url, { integrity, cache: 'reload' }));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(requests)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'aktivieren') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  e.respondWith(
    caches
      .open(CACHE)
      .then((c) => c.match(key, { ignoreSearch: true }))
      .then((hit) => hit || fetch(request)),
  );
});
