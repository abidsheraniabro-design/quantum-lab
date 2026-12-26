/* Quantum Lab — offline shell */
const CACHE = 'ql-shell-v1.8.0';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './workspace.css',
  './vault.js',
  './proxy.js',
  './memory.js',
  './automation.js',
  './agent-icons.js',
  './settings.js',
  './updater.js',
  './providers.js',
  './agent-tools.js',
  './agents.js',
  './chat-ui.js',
  './chat.js',
  './terminal.js',
  './vendor/xterm.bundle.js',
  './vendor/xterm.css',
  './github.js',
  './doctor.js',
  './apk-builder.js',
  './devtools.js',
  './marketplace.js',
  './media.js',
  './ui-studios.js',
  './gmail.js',
  './harnesses.js',
  './accounts.js',
  './cli-bridge.js',
  './download-tracker.js',
  './browser-agent.js',
  './app.js',
  './workspace.js',
  './vendor/editor.bundle.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
