// Cache only the generic offline page. All session and medical requests use the network.
const cacheName = "mc-offline-v1";
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(cacheName).then((c) => c.add("/offline.html"))),
);
self.addEventListener("fetch", (event) => {
  if (
    event.request.mode === "navigate" &&
    event.request.method === "GET" &&
    new URL(event.request.url).pathname === "/"
  ) {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.open(cacheName).then((c) => c.match("/offline.html")),
      ),
    );
  }
});
