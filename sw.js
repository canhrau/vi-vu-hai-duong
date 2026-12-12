const CACHE_NAME = "sieu-doc-hieu-v15";
const STATIC_ASSETS = ["./", "./logo.jpg", "./css/style.css", "./js/app.js", "./js/api.js", "./js/config.js", "./manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  if (event.request.url.includes("/api/")) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
