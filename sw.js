/* Opens the app without signal. Uses the network when it answers within 3 seconds, else the saved copy.
   Requests to GitHub for your data never pass through this cache. */
const CACHE = 'focus-list-v12', FILES = ['./', 'app.css', 'store.js', 'app.js', 'manifest.webmanifest', 'fonts/schibsted-grotesk-latin-wght-normal.woff2', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('focus-list-') && k != CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method != 'GET' || u.origin != location.origin || !u.href.startsWith(self.registration.scope)) return;
  const saved = () => caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }));
  const live = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, k))); } return r; });
  const slow = new Promise(r => setTimeout(r, 3000)).then(saved).then(r => r || live);
  e.respondWith(Promise.race([live, slow]).catch(async () => (await saved()) || Response.error()));
});
