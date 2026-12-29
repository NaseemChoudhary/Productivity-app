const CACHE_NAME = 'flowsheet-shell-v2';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './assets/favicon.svg',
  './assets/manifest.webmanifest',
  './css/tokens.css',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './js/app.js',
  './js/config.js',
  './js/google-sheets-oauth.js',
  './js/modal.js',
  './js/prayer-reminders.js',
  './js/prayer-times.js',
  './js/sheets-api.js',
  './js/store.js',
  './js/utils.js',
  './js/components/heatmap.js',
  './js/views/habits.js',
  './js/views/home.js',
  './js/views/namaaz.js',
  './js/views/notes.js',
  './js/views/settings.js',
  './js/views/tasks.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Only cache same-origin app assets; never intercept Google OAuth/Sheets/Drive APIs
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
