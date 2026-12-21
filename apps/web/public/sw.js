// Krikbuzz Live service worker: offline app shell and wicket push.
// The scorecard itself is persisted by the app (localStorage), not cached here.
const CACHE = 'krikbuzz-shell';
const SHELL = ['/favicon.svg', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];
const STATIC = /^\/(assets\/|icon-\d+\.png$|favicon\.svg$|manifest\.webmanifest$)/;
const ASSET_URL = /\/assets\/[^"'\s)]+/g;

const assetsIn = (html) => new Set(html.match(ASSET_URL) ?? []);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const res = await fetch('/', { cache: 'reload' });
      await cache.put('/', res.clone());
      // The page and every asset it references, so the shell works offline straight away.
      await cache.addAll([...SHELL, ...assetsIn(await res.text())]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all((await caches.keys()).filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      // Drop hashed assets the current index no longer references.
      const cache = await caches.open(CACHE);
      const index = await cache.match('/');
      const current = index ? assetsIn(await index.text()) : new Set();
      for (const req of await cache.keys()) {
        const { pathname } = new URL(req.url);
        if (pathname.startsWith('/assets/') && !current.has(pathname)) await cache.delete(req);
      }
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match(key);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  if (request.mode === 'navigate') event.respondWith(networkFirst(request, '/'));
  else if (STATIC.test(url.pathname)) event.respondWith(cacheFirst(request));
});

self.addEventListener('push', (event) => {
  const { title = 'Krikbuzz Live', body = '', url = '/', tag } = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(title, { body, tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { url } }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === location.origin);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
