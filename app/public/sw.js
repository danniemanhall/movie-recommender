// Keeps posters and icons on the phone so the app opens quickly. Pages, listings and saved data always come
// from the network first; sign-in pages are never cached.
const CACHE = "movie-night-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || e.request.mode === "navigate" || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/posters/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(caches.open(CACHE).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok && r.type === "basic") c.put(e.request, r.clone());
      return r;
    }));
  } else if (url.pathname === "/catalogue.json") {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok && r.type === "basic") { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request)));
  }
});
