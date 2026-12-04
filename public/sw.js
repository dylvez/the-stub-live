// The Stub Live's service worker: it keeps the app's own files so the app opens offline.
//
// What it keeps: this site's pages, scripts, styles, pictures and icons. Nothing else: not
// other sites' answers (Ticketmaster, Google, setlist.fm), not the app's /api/ pass-through,
// and never sign-in, the database or stored photos, which can be private. At most MAX_ENTRIES
// files; the oldest go first.
//
// Pages come from the network first, so a new release shows on the next visit (hosting sends
// pages and this file with no-cache). When offline: the stored page, else the stored app
// shell, else offline.html.
//
// History: v48 stopped caching Firebase traffic (old caches could hold private photos);
// v49 dropped the 1 MB pictures; v50 keeps static files only, with a cap and an offline page.
const CACHE_NAME = 'stub-live-v50';
const MAX_ENTRIES = 120;
const SHELL = '/index.html';
const OFFLINE = '/offline.html';
const PRECACHE_URLS = ['/', SHELL, OFFLINE, '/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

/** Only this site's own static files and pages, fetched without credentials. */
function isKeepable(request) {
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (request.headers.has('authorization')) return false;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/')) return false;
  if (url.search) return false; // query strings are app state, not files
  return request.mode === 'navigate' || /^\/(assets|images|icons)\//.test(url.pathname)
    || /\.(js|css|svg|png|jpg|jpeg|webp|woff2?|json)$/.test(url.pathname);
}

/** Keep the cache under MAX_ENTRIES, oldest first, never dropping the shell or offline page. */
async function trim(cache) {
  const keys = await cache.keys();
  const removable = keys.filter((req) => !PRECACHE_URLS.includes(new URL(req.url).pathname));
  const excess = keys.length - MAX_ENTRIES;
  for (let i = 0; i < excess && i < removable.length; i += 1) await cache.delete(removable[i]);
}

async function store(request, response) {
  if (!response.ok || response.type !== 'basic') return;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response);
  await trim(cache);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const keepable = isKeepable(request);

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (keepable) event.waitUntil(store(request, response.clone()));
          return response;
        })
        .catch(async () => (await caches.match(request)) ?? (await caches.match(SHELL)) ?? caches.match(OFFLINE))
    );
    return;
  }

  // Everything else this worker does not keep goes straight to the network, untouched.
  if (!keepable) return;

  // Built files have content-hashed names, so a stored copy is always right: use it first.
  // Other files (pictures, icons, manifest) come from the network, with the stored copy as backup.
  const hashed = new URL(request.url).pathname.startsWith('/assets/');
  event.respondWith(
    (hashed ? caches.match(request) : Promise.resolve(undefined)).then((stored) =>
      stored ?? fetch(request)
        .then((response) => {
          event.waitUntil(store(request, response.clone()));
          return response;
        })
        .catch(() => caches.match(request))
    )
  );
});
