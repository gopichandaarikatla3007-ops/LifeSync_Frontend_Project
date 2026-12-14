const CACHE_NAME = 'lifesync-static-v1';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/assets/icons/icon.svg',
  '/css/themes.css',
  '/css/style.css',
  '/css/components.css',
  '/css/dashboard.css',
  '/css/responsive.css',
  '/js/app.js',
  '/js/router.js',
  '/js/dashboard.js',
  '/js/state.js',
  '/js/utils.js',
  '/js/encryption.js',
  '/js/database.js',
  '/js/security.js',
  '/js/tasks.js',
  '/js/habits.js',
  '/js/calendar.js',
  '/js/focus.js',
  '/js/goals.js',
  '/js/journal.js',
  '/js/planner.js',
  '/js/analytics.js',
  '/js/notifications.js',
  '/js/settings.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin && url.hostname !== 'cdn.jsdelivr.net') {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      }).catch(() => {
        if (request.mode === 'navigate') {
          return caches.match('/index.html');
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
