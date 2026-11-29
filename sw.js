// Chessnet app worker.
// The page: newest version when the internet answers in time, otherwise the saved copy.
// Libraries and icons: saved copy first (so the app opens fast), refreshed quietly.
const CACHE = "chessnet-app-v2";
const FILES = "chessnet-files-v1";
const WAIT = 5000;

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.add("/")).catch(() => {})
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(k => k.startsWith("chessnet-app-") && k !== CACHE)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// only these fixed files are saved; Supabase and Lichess always go to the internet
function isAppFile(url) {
  if (url.origin === self.location.origin) {
    return url.pathname === "/icon-192.png" || url.pathname === "/icon-512.png";
  }
  return (url.hostname === "cdn.jsdelivr.net" &&
      /^\/npm\/(@supabase\/supabase-js@|@tabler\/icons-webfont@)/.test(url.pathname)) ||
    (url.hostname === "cdnjs.cloudflare.com" && url.pathname.startsWith("/ajax/libs/chess.js/"));
}

function openPage(event) {
  const url = new URL(event.request.url);
  const fresh = fetch(event.request).then(async response => {
    const type = response.headers.get("content-type") || "";
    if (response.ok && !response.redirected && !url.search && type.includes("text/html")) {
      const cache = await caches.open(CACHE);
      await cache.put("/", response.clone());
    }
    return response;
  });
  // keep downloading even if the saved copy is shown first
  event.waitUntil(fresh.catch(() => {}));

  const savedAfterWait = new Promise(resolve => setTimeout(resolve, WAIT))
    .then(() => caches.match("/"))
    .then(saved => saved || fresh);

  return Promise.race([fresh, savedAfterWait]).catch(async () =>
    (await caches.match("/")) ||
    new Response("You are offline. Check your internet and try again.",
      { headers: { "Content-Type": "text/plain" } })
  );
}

async function appFile(event) {
  const cache = await caches.open(FILES);
  const key = event.request.url;
  const saved = await cache.match(key);
  const update = fetch(key, { mode: "cors", credentials: "omit" }).then(async response => {
    if (response.ok) await cache.put(key, response.clone());
    return response;
  });
  if (saved) {
    event.waitUntil(update.catch(() => {}));
    return saved;
  }
  return update.catch(() => fetch(event.request));
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    if (url.origin === self.location.origin &&
        (url.pathname === "/" || url.pathname === "/index.html")) {
      event.respondWith(openPage(event));
    }
    return;
  }

  if (isAppFile(url)) event.respondWith(appFile(event));
});
