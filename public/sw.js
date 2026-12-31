const CACHE_NAME = 'skilab-pwa-v3';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './samples/demo-board-front.jpg',
  './samples/demo-board-side.jpg',
  './samples/demo-board-back.jpg'
];

self.addEventListener('install', (event) => {
  const base = self.registration.scope;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const urlsToCache = new Set(PRECACHE_ASSETS.map((p) => new URL(p, base).toString()));

      // Dynamically precache Vite's hashed ./assets/*.js and ./assets/*.css bundles on first visit
      try {
        const htmlUrl = new URL('./index.html', base).toString();
        const res = await fetch(htmlUrl, { cache: 'no-cache' });
        if (res.ok) {
          const html = await res.text();
          await cache.put(
            new Request(htmlUrl),
            new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
          );
          const assetMatches = html.matchAll(/(?:src|href)=["'](\.\/assets\/[^"']+)["']/g);
          for (const m of assetMatches) {
            urlsToCache.add(new URL(m[1], base).toString());
          }
        }
      } catch {}

      await Promise.allSettled(
        Array.from(urlsToCache).map((u) =>
          cache.add(new Request(u, { cache: 'no-cache' })).catch(() => {})
        )
      );
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

async function matchCached(request) {
  const hit = await caches.match(request, { ignoreVary: true });
  if (hit) return hit;
  return caches.match(request.url, { ignoreVary: true });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // CRITICAL for iOS Safari: NEVER intercept Range requests or video media files through Service Worker!
  if (request.headers.has('range') || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url.pathname)) {
    return;
  }

  const isHtmlNav =
    request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html');

  // Cache-first for heavy immutable local MediaPipe WASM/model files so offline ski resort sessions stay instant
  const isHeavyImmutable =
    url.pathname.includes('/mediapipe/') ||
    url.pathname.endsWith('.wasm') ||
    url.pathname.endsWith('.task');

  if (isHeavyImmutable) {
    event.respondWith(
      matchCached(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => {});
          }
          return resp;
        });
      })
    );
    return;
  }

  // Network-first with ignoreVary cache fallback for app shell, hashed Vite bundles, and posters
  event.respondWith(
    (isHtmlNav ? fetch(request.url, { cache: 'no-store' }) : fetch(request))
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(request, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(async () => {
        const cached = await matchCached(request);
        if (cached) return cached;
        if (isHtmlNav) {
          return (
            (await caches.match(new URL('./index.html', self.registration.scope).toString(), { ignoreVary: true })) ||
            (await caches.match(new URL('./', self.registration.scope).toString(), { ignoreVary: true }))
          );
        }
        return undefined;
      })
  );
});
