// Hoopmeter – service worker.
// Bewaart de app-bestanden in een cache met versienummer, zodat de app na het
// eerste bezoek ook zonder netwerk werkt.
// LET OP: verhoog CACHE_VERSIE bij elke wijziging aan een app-bestand.

const CACHE_VERSIE = 'hoopmeter-v3';

const BESTANDEN = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/core.js',
  './js/db.js',
  './js/dom.js',
  './js/schets.js',
  './js/rapport.js',
  './js/velden.js',
  './js/foto.js',
  './js/kantel.js',
  './js/zoomvlak.js',
  './js/scan.js',
  './js/puntenwolk.js',
  './js/import-worker.js',
  './icons/icon.svg',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSIE).then((cache) => cache.addAll(BESTANDEN.map((url) => new Request(url, { cache: 'reload' })))),
  );
  // Geen skipWaiting hier: een nieuwe versie wacht tot de gebruiker op "Vernieuwen" tikt.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const namen = await caches.keys();
      await Promise.all(namen.filter((n) => n.startsWith('hoopmeter-') && n !== CACHE_VERSIE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'NU_ACTIVEREN') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const verzoek = event.request;
  if (verzoek.method !== 'GET') return;
  const url = new URL(verzoek.url);
  if (url.origin !== self.location.origin) return;

  // Pagina openen (ook met #adres): altijd de app-pagina uit de cache.
  if (verzoek.mode === 'navigate') {
    const pad = url.pathname;
    const isApp = pad.endsWith('/') || pad.endsWith('/index.html');
    if (isApp) {
      event.respondWith(
        (async () => {
          const cache = await caches.open(CACHE_VERSIE);
          return (await cache.match('./index.html')) || fetch(verzoek);
        })(),
      );
      return;
    }
  }

  // Overige app-bestanden: eerst uit de cache, anders van het netwerk.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSIE);
      const bewaard = await cache.match(verzoek, { ignoreSearch: true });
      return bewaard || fetch(verzoek);
    })(),
  );
});
