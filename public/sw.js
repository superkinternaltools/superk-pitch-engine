// Keeps the meeting's slides on the prospect's phone so a weak signal doesn't stop the meeting.
const CACHE = "sk-slides-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "cache") {
    e.waitUntil(caches.open(CACHE).then((c) => Promise.all(e.data.urls.map(async (u) => {
      if (await c.match(u)) return;
      try { const r = await fetch(u, { mode: "no-cors" }); await c.put(u, r); } catch (_) { /* try again next visit */ }
    }))));
  }
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || !u.pathname.includes("/storage/v1/object/public/slides/")) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request.url);
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) c.put(e.request.url, r.clone());
    return r;
  }));
});
