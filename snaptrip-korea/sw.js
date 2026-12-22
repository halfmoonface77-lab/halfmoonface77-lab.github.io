/* SnapTrip Korea — service worker
 * Caches the app shell + curated spot database so the PWA opens offline.
 * Never caches /api calls or cross-origin requests (photos never linger in caches).
 */
const CACHE_NAME = 'snaptrip-korea-shell-v17'; // v17: affiliate slot UI behind affiliate-offers.json (enabled:false → zero UX change until deep links are pasted) (2026-12-22)

const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './engine.js',
  './exif.js',
  './manifest.json',
  './data/spots-seed.json',
  './affiliate-offers.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
  // cache: 'reload' bypasses the browser HTTP cache (Pages sends max-age=600),
  // so a new deploy is stored fresh instead of a stale 10-minute-old copy.
  const requests = SHELL_ASSETS.map((asset) => new Request(new URL(asset, self.registration.scope), { cache: 'reload' }));
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(requests))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (err) {
    return;
  }
  // Only handle same-origin static assets. Worker API calls and cross-origin requests pass through.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') !== -1) return;

  const putInCache = (res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
    }
    return res;
  };

  const fromNetwork = () => fetch(req).then(putInCache);

  if (req.mode === 'navigate') {
    // Network first for the page so updates arrive, with the cached shell as offline fallback.
    event.respondWith(
      fromNetwork().catch(() =>
        caches
          .match(req, { ignoreSearch: true })
          .then((hit) => hit || caches.match('./index.html'))
          .then((hit) => hit || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } }))
      )
    );
    return;
  }

  if (req.destination === 'image') {
    // Icons: cache first (rarely change), refreshed in the background.
    event.respondWith(
      caches.match(req, { ignoreSearch: true }).then((cached) => {
        const network = fromNetwork().catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  // Code, styles, manifest and data: network first so a new deploy is shown at once,
  // falling back to the cached copy when offline.
  event.respondWith(
    fromNetwork().catch(() =>
      caches
        .match(req, { ignoreSearch: true })
        .then((hit) => hit || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } }))
    )
  );
});
