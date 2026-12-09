const CACHE_NAME = "floxzert-shell-v6";
const APP_SHELL = [
  "index.html",
  "styles.css",
  "app.js",
  "feature_catalog.js",
  "cloud-config.js",
  "vendor/polygon-clipping.umd.min.js",
  "vector_geometry.js",
  "image_adjustments.js",
  "image_clone.js",
  "media_audio.js",
  "media_waveform.js",
  "model3d_geometry.js",
  "zip_archive.js",
  "manifest.webmanifest",
  "pwa.js",
  "pwa-icon-192.png",
  "pwa-icon-512.png"
];
const APP_SHELL_URLS = new Set(
  APP_SHELL.map(asset => new URL(asset, self.registration.scope).href)
);

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL.map(asset => new URL(asset, self.registration.scope))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith("floxzert-shell-") && key !== CACHE_NAME)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const navigation = request.mode === "navigate";
  if (!navigation && !APP_SHELL_URLS.has(url.href)) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok && response.type === "basic") {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (navigation) {
        const appShell = await caches.match(new URL("index.html", self.registration.scope));
        if (appShell) return appShell;
      }
      return new Response("This resource is unavailable offline.", {
        status: 503,
        statusText: "Offline"
      });
    }
  })());
});
