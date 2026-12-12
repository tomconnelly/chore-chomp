// Offline cache. Bump VERSION on every release (keep in step with APP_VERSION in js/core.js).
const VERSION = '1.2.0';
const CACHE = `chore-chomp-${VERSION}`;

const FILES = [
  './',
  'index.html',
  'guide.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/core.js',
  'js/store.js',
  'js/persist.js',
  'js/ui.js',
  'js/fx.js',
  'js/mascot.js',
  'js/kid.js',
  'js/buy.js',
  'js/celebrate.js',
  'js/game.js',
  'js/bonus.js',
  'js/stats.js',
  'js/questions.js',
  'js/parent.js',
  'fonts/fredoka-latin.woff2',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chore-chomp-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

// Cache first: the app works the same with or without signal.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      if (e.request.mode === 'navigate') return caches.match('index.html');
      return fetch(e.request);
    }),
  );
});
