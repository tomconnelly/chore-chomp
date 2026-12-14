// Offline cache. Bump VERSION on every release (keep in step with APP_VERSION in js/core.js).
const VERSION = '1.2.1';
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
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES))
      // No app window open (e.g. the old worker left a blank error page): take over now
      // rather than waiting for an update banner nobody can see.
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then((wins) => { if (!wins.length) self.skipWaiting(); }),
  );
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
// Never answer with nothing: if the cache is missing (iOS can evict it while keeping
// this worker), go to the network, and only then fall back to a cached page.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const navigate = e.request.mode === 'navigate';
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true })
      .then((hit) => hit || fetch(e.request))
      .catch(() => (navigate ? caches.match('index.html') : undefined))
      .then((res) => res || (navigate ? fetch(e.request) : Response.error())),
  );
});
