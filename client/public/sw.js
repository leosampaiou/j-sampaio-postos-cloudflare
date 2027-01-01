const CACHE_PREFIX = "jsampaio-shell-";
const CACHE = `${CACHE_PREFIX}v2`;
const SHELL = [
  "/",
  "/manifest.webmanifest",
  "/logo-jsampaio.png",
  "/icons/app-192.png",
];
self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      await cache.addAll(SHELL);
      await self.skipWaiting();
    })
  );
});
self.addEventListener("activate", event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/manus-storage/")
  )
    return;

  const isNavigation = request.mode === "navigate";
  const shouldCache =
    url.pathname === "/" ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/logo-jsampaio.png";

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.ok && shouldCache) {
          event.waitUntil(
            caches
              .open(CACHE)
              .then(cache => cache.put(request, response.clone()))
          );
        }
        return response;
      } catch {
        if (isNavigation) {
          if (self.navigator.onLine === false) {
            const cachedPage =
              (await caches.match(request)) ?? (await caches.match("/"));
            if (cachedPage) return cachedPage;
          }
          return new Response(
            "Não foi possível atualizar o sistema. Verifique sua conexão e tente novamente.",
            {
              status: 503,
              headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "Cache-Control": "no-store",
              },
            }
          );
        }

        return (await caches.match(request)) ?? Response.error();
      }
    })()
  );
});
