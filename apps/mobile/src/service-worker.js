const scope = self.registration.scope;
const cachePrefix = `krafto-shell:${scope}:`;
const cacheName = cachePrefix + version;
const shellUrls = new Set(shell.map(file => new URL(file, scope).href));
const shellPage = new URL('index.html', scope).href;
const apiPath = new URL('api/', scope).pathname;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...shellUrls])));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(cachePrefix) && name !== cacheName).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(scope) || (url.pathname === apiPath.slice(0, -1) || url.pathname.startsWith(apiPath))) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(shellPage)) ?? Response.error();
    }));
  } else if (shellUrls.has(url.href)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(request)) ?? fetch(request)));
  }
});
