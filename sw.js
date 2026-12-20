// Chessnet app worker.
// The page: the newest copy first, the saved copy only on a very slow network.
// Libraries and icons: saved copy first (so the app opens fast), refreshed quietly.
const CACHE = "chessnet-app-v5";
const FILES = "chessnet-files-v1";

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(["/", "/icon-192.png", "/icon-512.png"])).catch(() => {})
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

// The page: the newest copy from the internet first (waits up to 4 seconds), so every upload shows up at once.
// On a very slow network it opens the saved copy and quietly fetches the new one for next time.
async function openPage(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match("/");
  const net = fetch("/", { cache: "no-store" }).then(async response => {
    const type = response.headers.get("content-type") || "";
    if (!response.ok || response.redirected || !type.includes("text/html")) throw new Error("bad");
    await cache.put("/", response.clone());
    return response;
  });
  if (!saved) return net.catch(() => new Response("You are offline. Check your internet and try again.",
    { headers: { "Content-Type": "text/plain" } }));
  const slow = new Promise(resolve => setTimeout(() => resolve(null), 4000));
  const first = await Promise.race([net.catch(() => null), slow]);
  if (first) return first;
  event.waitUntil(net.then(async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    open.forEach(c => c.postMessage({ type: "cn-update" }));
  }).catch(() => {}));
  return saved;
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

// ===== NOTIFICATIONS =====
const PUSH_URL = "https://hezjsdywyzgxbavavlyh.supabase.co/rest/v1/rpc/chessnet_push_peek";
const PUSH_KEY = "sb_publishable_9G4RvWQem_cxBfNomuyoRQ_8x_PdZSE"; // the public key already in index.html

self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let note = null;
    try {
      const sub = await self.registration.pushManager.getSubscription();
      const res = await fetch(PUSH_URL, {
        method: "POST",
        headers: { apikey: PUSH_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ p_endpoint: sub.endpoint })
      });
      if (res.ok) note = await res.json();
    } catch (e) {}
    const title = (note && note.title) || "Chessnet";
    const body = (note && note.body) || "You have something new in Chessnet.";
    // no pop-up for chat while you are already looking at the app (tests always show)
    if (!body.startsWith("Test:")) {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (open.some(c => c.focused)) return;
    }
    await self.registration.showNotification(title, {
      body: body, icon: "/icon-192.png", badge: "/icon-192.png",
      tag: "chessnet-chat", renotify: true, data: { url: "/#chessnet-groups" }
    });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (open.length) return open[0].focus();   // keep your screen (and any game) as it is
    return self.clients.openWindow(url);
  })());
});
