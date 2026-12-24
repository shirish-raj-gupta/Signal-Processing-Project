// Offline support. Pages are fetched network-first, so a new deployment shows up on the next
// visit; everything else (Vite's content-hashed assets, icons) is served cache-first.
const CACHE = 'sp09-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const network = () =>
    fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    });
  event.respondWith(
    request.mode === 'navigate'
      ? network().catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
      : caches.match(request).then((hit) => hit || network()),
  );
});
