// Biyokart service worker: uygulama kabuğunu önbelleğe alır, çevrimdışıyken
// son görülen sayfaları açar. API yanıtları asla önbelleğe alınmaz.
const VERSION = "biyokart-v7";
const SHELL = [
  "/giris", "/panel", "/saat",
  "/app/app.css", "/app/i18n.js", "/app/i18n-en.js", "/app/ask.js", "/app/rhythm.js", "/app/bp.js", "/app/panel.js", "/app/care.js", "/app/giris.js", "/app/saat.js",
  "/img/logo.svg", "/img/icon-192.png", "/manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Ağ öncelikli: her zaman güncel sürüm, bağlantı yoksa önbellek
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic" && !res.redirected) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("/panel")))
  );
});
