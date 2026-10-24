const CACHE_PREFIX = 'schoolsys-';
const CACHE_NAME = `${CACHE_PREFIX}static-v1`;
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/ishema-mark.png',
  '/favicon.svg',
];
const STATIC_ROOT_ASSETS = new Set([
  '/icon-192.png',
  '/icon-512.png',
  '/ishema-mark.png',
  '/favicon.svg',
  '/inoni-logo.png',
  '/logo.png',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) => cacheName.startsWith(CACHE_PREFIX) && cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const requestUrl = new URL(request.url);
  const isApiRequest = requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/');
  const isBackendPort = requestUrl.port === '4000';
  if (isApiRequest || isBackendPort) {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
    return;
  }
  if (request.method !== 'GET' || requestUrl.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedShell = await caches.match('/index.html');
        return cachedShell || Response.error();
      }),
    );
    return;
  }

  const isBuiltAsset = requestUrl.pathname.startsWith('/assets/');
  const isKnownRootAsset = STATIC_ROOT_ASSETS.has(requestUrl.pathname);
  if (!isBuiltAsset && !isKnownRootAsset) return;

  const cachePromise = caches.open(CACHE_NAME);
  const networkUpdate = cachePromise.then((cache) => fetch(request).then(async (response) => {
    if (response.ok && response.type === 'basic') {
      await cache.put(request, response.clone());
    }
    return response;
  }));
  event.waitUntil(networkUpdate.catch((error) => {
    console.warn('PWA asset refresh failed:', error);
  }));
  event.respondWith(
    cachePromise
      .then((cache) => cache.match(request))
      .then((cachedResponse) => cachedResponse || networkUpdate),
  );
});