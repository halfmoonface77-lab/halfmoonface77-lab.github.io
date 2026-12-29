/* SnapTrip Korea — service worker
 * Caches the app shell + curated spot database so the PWA opens offline.
 * Never caches /api calls or cross-origin requests (photos never linger in caches).
 */
const CACHE_NAME = 'snaptrip-korea-shell-v29'; // v29: Kali Day 9 patch (2026-12-29) — Ojukheon sign-only guard + Gyeonggijeon counterpart chip, Gyeonggijeon reverse guard, Homigot Hand of Harmony name fix, Yeojwacheon · Homigot Sunrise Square DB, Cheonggyecheon · Daereungwon metadata + best-time (evening / late-afternoon), Changwon↔Jinhae city group, Start over clears search
const SHELL_CACHE_PREFIX = 'snaptrip-korea-shell-';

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
  './editorial-guides.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './assets/hero-seoul.jpg',
  './assets/sample-busan-day.jpg',
  './assets/sample-gangnam-skyline.jpg',
  './assets/sample-one-wonder.jpg',
  './assets/sample-royal-night.jpg',
  './assets/sample-seoul-classics.jpg',
  './assets/spot-banpo-hangang-park.jpg',
  './assets/spot-bukchon-hanok-village.jpg',
  './assets/spot-changdeokgung.jpg',
  './assets/spot-gamcheon-culture-village.jpg',
  './assets/spot-gwangalli-beach.jpg',
  './assets/spot-gwangjang-market.jpg',
  './assets/spot-gyeongbokgung.jpg',
  './assets/spot-haeundae-beach.jpg',
  './assets/spot-insadong.jpg',
  './assets/spot-lotte-world-tower.jpg',
  './assets/spot-myeongdong.jpg',
  './assets/spot-namsan-seoul-tower.jpg',
  './assets/spot-starfield-library.jpg'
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
  // v28 (Kali Day 8 P3): an old shell cache (e.g. the previous v26/v27 shell) could survive when
  // an outgoing worker kept writing to it during the switch. Delete every stale snaptrip-korea-shell-*
  // cache — before and after claim — and leave other apps' caches on this shared origin alone.
  const purge = () => caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k !== CACHE_NAME && k.indexOf(SHELL_CACHE_PREFIX) === 0).map((k) => caches.delete(k))
  ));
  event.waitUntil(
    purge()
      .then(() => self.clients.claim())
      .then(purge)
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
    if (!res || !res.ok) return res;
    // An outgoing worker that is no longer the active worker must not (re)create its old cache.
    if (self.registration && self.registration.active && self.registration.active !== self) return res;
    const copy = res.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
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
