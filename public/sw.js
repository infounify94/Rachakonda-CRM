// Minimal CRM Service Worker:
// - Never caches /api/* responses (central database remains authoritative)
// - Enables browser PWA installability and provides an offline fallback notice
const CACHE_NAME = "rachakonda-crm-shell-v1";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith("/api/") || event.request.method !== "GET") {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          "<!doctype html><html><body style='font-family:sans-serif;padding:2rem;background:#f6f7f9;color:#0f172a'><h2>You are offline</h2><p>Rachakonda CRM requires an active internet connection to sync live leads and calls.</p></body></html>",
          {
            status: 503,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          },
        ),
    ),
  );
});
