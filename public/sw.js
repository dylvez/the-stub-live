// Bumped to v48 when Firebase traffic stopped being cached: activating this version deletes
// the older caches, which may hold copies of private stub photos. v49 (Phase C): drops the old
// 1 MB pictures that were replaced or removed.
const CACHE_NAME = 'stub-live-v49';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Sign-in, the database and stored photos can be private. They are never copied into this
// cache, which outlives sign-out. Firestore keeps its own offline copy, cleared at sign-out.
const PRIVATE_HOSTS = [
  'firebasestorage.googleapis.com',
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
];

function isPrivateRequest(request) {
  const url = new URL(request.url);
  if (request.headers.has('authorization')) return true;
  if (PRIVATE_HOSTS.includes(url.hostname)) return true;
  if (url.hostname.endsWith('.firebasestorage.app') || url.hostname.endsWith('.firebaseapp.com')) return true;
  // Local Firebase emulators (npm run emulators) on another port of this machine.
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  return local && url.origin !== self.location.origin;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (isPrivateRequest(event.request)) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, clone);
        });
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
