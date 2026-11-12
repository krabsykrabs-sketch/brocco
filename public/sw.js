// Brocco service worker.
//
// v6 — what each kind of request gets, and why:
//
//   navigations            network-first, 3s timeout → cached page → offline page.
//                          Only a final 200 that was NOT redirected is cached: a
//                          signed-out visit answers every page with a redirect to
//                          /login, and caching that would serve the login page as
//                          "/today" forever after.
//   /_next/static/*        cache-first. Content-hashed and immutable, so the JS a
//                          cached page asks for is always the JS it was built with.
//   /exercise-art/*        cache-first, in a cache that survives deploys (155
//                          drawings, 12 MB — nobody should re-download them).
//   GET /api/today|events|plan|profile
//                          network-first, 4s timeout → last good response, marked
//                          with X-SW-Cached-At so the page can say "offline —
//                          showing data from 07:12". Deliberately NOT cache-first:
//                          the page layer (src/lib/use-api.ts) already paints from
//                          its own cache and then revalidates, and that
//                          revalidation — in particular the refetch right after a
//                          mutation — must see the server, not a stale copy.
//   every other /api, and every non-GET
//                          untouched. Never cached.
//
// The API and page caches are per-user data: they are dropped on logout (the
// page posts CLEAR_API_CACHE) and whenever any API response comes back 401.
//
// Deploys: the new worker takes over at once (skipWaiting + clients.claim)
// and deletes every cache from older versions, so old cached HTML can never
// keep talking to a new API.

const VERSION = 'v6';
const STATIC_CACHE = `brocco-static-${VERSION}`;
const PAGES_CACHE = `brocco-pages-${VERSION}`;
const API_CACHE = `brocco-api-${VERSION}`;
const ART_CACHE = 'brocco-art'; // unversioned on purpose
const KEEP = [STATIC_CACHE, PAGES_CACHE, API_CACHE, ART_CACHE];

const SHELL_PAGES = ['/today', '/calendar', '/chat', '/plan', '/history', '/workout', '/kitchen', '/more', '/settings', '/legal'];
const SHELL_ASSETS = ['/brand/brocco-runner.png', '/icons/icon-64.png', '/icons/icon-192.png'];

const API_CACHEABLE = ['/api/today', '/api/events', '/api/plan', '/api/profile'];
const API_CACHE_MAX = 30; // /api/events mints one entry per range viewed
const PAGES_CACHE_MAX = 80; // pages + their RSC payloads
const NAV_TIMEOUT_MS = 3000;
const IS_DEV_HOST = ['localhost', '127.0.0.1'].includes(self.location.hostname);
const API_TIMEOUT_MS = 4000;

/** A response worth keeping: a real 200 from our origin that is what was asked for, not a redirect's destination. */
function cacheable(response) {
  return !!response && response.status === 200 && response.type === 'basic' && !response.redirected;
}

async function put(cacheName, request, response) {
  try {
    const cache = await caches.open(cacheName);
    await cache.put(request, response);
  } catch { /* quota, or the cache was deleted under us */ }
}

async function precache(cacheName, url) {
  try {
    const response = await fetch(url, { credentials: 'same-origin' });
    if (cacheable(response)) await put(cacheName, url, response);
  } catch { /* offline install — the page gets cached on first visit instead */ }
}

self.addEventListener('install', (event) => {
  // Only the three small assets hold up install; the pages are warmed after
  // the worker has taken control (below), so a slow page render can never
  // delay a new version taking over.
  event.waitUntil(Promise.all(SHELL_ASSETS.map((u) => precache(STATIC_CACHE, u))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
      .then(() => warmPages())
  );
});

async function warmPages() {
  const cache = await caches.open(PAGES_CACHE);
  await Promise.all(SHELL_PAGES.map(async (u) => {
    if (!(await cache.match(u))) await precache(PAGES_CACHE, u);
  }));
}

function clearUserCaches() {
  return Promise.all([caches.delete(API_CACHE), caches.delete(PAGES_CACHE)]);
}

self.addEventListener('message', (event) => {
  const type = event.data && event.data.type;
  if (type === 'CLEAR_API_CACHE') event.waitUntil(clearUserCaches());
  if (type === 'SKIP_WAITING') self.skipWaiting();
  // A signed-in page asks for the shell to be warmed: at install time the user
  // is usually still on /login, where every page answers with a redirect.
  if (type === 'WARM_PAGES') event.waitUntil(warmPages());
});

// --- Web Push: show event reminders even when the app is closed ---
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* non-JSON payload */ }
  const title = data.title || 'Brocco';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/today' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/today';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});

// The push service rotated or expired this device's subscription. Without
// this, reminders silently stop until the user re-enables them in Settings.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      let sub = event.newSubscription || null;
      if (!sub) {
        const options = event.oldSubscription && event.oldSubscription.options;
        let key = options && options.applicationServerKey;
        if (!key) {
          const res = await fetch('/api/push/vapid', { credentials: 'same-origin' });
          if (!res.ok) return;
          const body = await res.json();
          key = body.publicKey || body.key;
        }
        if (!key) return;
        sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }
      // Same endpoint and body shape the Settings toggle uses.
      await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });
      if (event.oldSubscription && event.oldSubscription.endpoint !== sub.endpoint) {
        await fetch('/api/push/unsubscribe', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: event.oldSubscription.endpoint }),
        }).catch(() => {});
      }
    } catch { /* signed out or offline — Settings re-subscribes on next toggle */ }
  })());
});

// --- Fetch strategies ---

const OFFLINE_HTML = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Brocco</title><style>body{background:#faf6ea;color:#26301a;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center}.c{max-width:300px;padding:1rem}img{width:72px;height:72px;margin-bottom:0.75rem;border-radius:9999px;border:2px solid #26301a}p{color:#535a43;font-size:0.9375rem;font-weight:600;margin:0 0 1rem}button{font:inherit;font-weight:800;font-size:1rem;background:#9ccb2e;color:#26301a;border:2px solid #26301a;border-radius:12px;padding:0.625rem 1.5rem;box-shadow:2px 2px 0 #d8d2bc}</style></head><body><div class="c"><img src="/icons/icon-192.png" alt=""><p id="m">You\'re offline. Check your connection and try again.</p><button id="b" onclick="location.reload()">Try again</button></div><script>var m={de:["Du bist offline. Prüfe deine Verbindung und versuch es noch einmal.","Nochmal versuchen"],es:["Estás sin conexión. Comprueba tu conexión e inténtalo de nuevo.","Reintentar"]};var l=((navigator.languages&&navigator.languages[0])||navigator.language||"").slice(0,2).toLowerCase();if(m[l]){document.getElementById("m").textContent=m[l][0];document.getElementById("b").textContent=m[l][1];document.documentElement.lang=l;}window.addEventListener("online",function(){location.reload()});</script></body></html>';

function offlinePage() {
  return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

function timeout(ms) {
  return new Promise((resolve) => setTimeout(() => resolve(null), ms));
}

/**
 * Network-first with a deadline. If the network hasn't answered within `ms`
 * and there is a cached copy, serve the copy — the network request carries on
 * and refreshes the cache for next time. With no cached copy there is nothing
 * better to offer, so keep waiting for the network.
 */
async function networkFirst(event, cacheName, ms, { matchOptions, onFallback, stamp, maxEntries } = {}) {
  const request = event.request;
  const network = fetch(request).then((response) => {
    if (cacheable(response)) {
      let copy = response.clone();
      if (stamp) {
        // Remember when this was fetched, so a later fallback can say how old it is.
        const headers = new Headers(copy.headers);
        headers.set('X-SW-Fetched-At', String(Date.now()));
        copy = new Response(copy.body, { status: 200, headers });
      }
      event.waitUntil(put(cacheName, request, copy).then(() => (maxEntries ? trim(cacheName, maxEntries) : undefined)));
    }
    return response;
  });
  // Swallow here so a late failure after we've answered from cache isn't an unhandled rejection.
  const settled = network.catch(() => null);

  const first = await Promise.race([settled, timeout(ms)]);
  if (first) return first;

  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, matchOptions);
  if (cached) return onFallback ? onFallback(cached) : cached;
  return settled; // null if the network failed outright
}

async function cacheFirst(event, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (cacheable(response)) event.waitUntil(put(cacheName, event.request, response.clone()));
  return response;
}

async function trim(cacheName, max) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    // keys() is insertion-ordered: the oldest entries go first
    await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
  } catch { /* best effort */ }
}

/** Re-label a cached API response so the page knows it is looking at an old copy, and how old. */
async function markStale(cached) {
  const headers = new Headers(cached.headers);
  headers.set('X-SW-Cached-At', cached.headers.get('X-SW-Fetched-At') || '0');
  return new Response(await cached.blob(), { status: 200, headers });
}

async function apiData(event) {
  const response = await networkFirst(event, API_CACHE, API_TIMEOUT_MS, {
    onFallback: markStale, stamp: true, maxEntries: API_CACHE_MAX,
  });
  if (!response) {
    // Offline with nothing cached: an explicit "no network" answer the page can tell apart from a server error.
    return new Response(JSON.stringify({ error: '' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'X-SW-Offline': '1' },
    });
  }
  if (response.status === 401) event.waitUntil(clearUserCaches());
  return response;
}

async function navigation(event) {
  // A cached /calendar answers /calendar?view=day&date=… too: the page reads its own query string.
  const response = await networkFirst(event, PAGES_CACHE, NAV_TIMEOUT_MS, {
    matchOptions: { ignoreSearch: true }, maxEntries: PAGES_CACHE_MAX,
  });
  return response || offlinePage();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return; // never touch a mutation

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/')) {
    // Auth endpoints (OAuth redirects, logout) and streams are the browser's business.
    if (url.pathname.startsWith('/api/auth') || url.pathname.startsWith('/api/strava/auth')) return;
    // Everything not on the short list goes straight to the network, uncached.
    // (The page reports a 401 from those itself — see CLEAR_API_CACHE.)
    if (API_CACHEABLE.includes(url.pathname) && request.mode !== 'navigate') {
      event.respondWith(apiData(event));
    }
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(navigation(event));
    return;
  }

  if (url.pathname.startsWith('/exercise-art/')) {
    event.respondWith(cacheFirst(event, ART_CACHE).catch(() => new Response('', { status: 504 })));
    return;
  }

  // Production chunks are content-hashed; `next dev` reuses chunk URLs across
  // edits, so on localhost they stay network-first (below) or HMR would serve stale code.
  if (url.pathname.startsWith('/_next/static/') && !IS_DEV_HOST) {
    event.respondWith(cacheFirst(event, STATIC_CACHE).catch(() => new Response('', { status: 504 })));
    return;
  }

  // Client-side navigation payloads (RSC) are per-user page data: same cache
  // as the pages, so logout clears them together.
  const isRsc = request.headers.get('RSC') === '1' || url.searchParams.has('_rsc');
  event.respondWith(
    networkFirst(event, isRsc ? PAGES_CACHE : STATIC_CACHE, NAV_TIMEOUT_MS, isRsc ? { maxEntries: PAGES_CACHE_MAX } : undefined)
      .then((response) => response || new Response('', { status: 504 }))
  );
});
