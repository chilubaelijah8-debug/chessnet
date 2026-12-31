// Chessnet service worker v7: opens instantly from the saved copy, updates in the background.
// Supabase and Lichess requests always go straight to the network.
const CACHE = "chessnet-app-v7";
const FILES = "chessnet-files-v3";
const LIBS = [
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
  "https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js",
  "https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@3/dist/tabler-icons.min.css"
];

async function fetchPage() {
  const response = await fetch("/", { cache: "no-store" });
  const type = response.headers.get("content-type") || "";
  if (!response.ok || response.redirected || !type.includes("text/html")) throw new Error("page not available");
  const cache = await caches.open(CACHE);
  await cache.put("/", response.clone());
  return response;
}

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    try { await fetchPage(); } catch (e) {}
    try {
      const cache = await caches.open(CACHE);
      await cache.addAll(["/icon-192.png", "/icon-512.png"]);
    } catch (e) {}
    const files = await caches.open(FILES);
    await Promise.all(LIBS.map(async u => {
      try { if (!(await files.match(u))) await files.add(new Request(u, { mode: "no-cors" })); } catch (e) {}
    }));
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key =>
        (key.startsWith("chessnet-app-") && key !== CACHE) ||
        (key.startsWith("chessnet-files-") && key !== FILES))
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isLib(url) {
  return (
    url.hostname === "cdn.jsdelivr.net" &&
    /^\/npm\/(@supabase\/supabase-js@|@tabler\/icons-webfont@)/.test(url.pathname)
  ) || (
    url.hostname === "cdnjs.cloudflare.com" &&
    url.pathname.startsWith("/ajax/libs/chess.js/")
  );
}

// Show the saved page at once; fetch the newest copy for next time.
async function openPage(event) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match("/");
  if (saved) {
    event.waitUntil(fetchPage().catch(() => {}));
    return saved;
  }
  try { return await fetchPage(); } catch (e) {}
  return new Response(
    "Chessnet is offline and no saved app page is available. Check your internet connection and try again.",
    { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
  );
}

// Libraries and icons: saved copy first, quietly refreshed afterwards.
async function libFile(event) {
  const request = event.request;
  const cache = await caches.open(FILES);
  const saved = await cache.match(request.url);
  const refresh = fetch(request.url, { mode: "cors", credentials: "omit" })
    .then(res => { if (res.ok) cache.put(request.url, res.clone()); return res; })
    .catch(() => null);
  if (saved) { event.waitUntil(refresh); return saved; }
  const res = await refresh;
  return res || fetch(request);
}

let lastRefresh = 0;
self.addEventListener("message", event => {
  if (event.data === "refresh" && Date.now() - lastRefresh > 120000) {
    lastRefresh = Date.now();
    event.waitUntil(fetchPage().catch(() => {}));
  }
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate" && url.origin === self.location.origin &&
      (url.pathname === "/" || url.pathname === "/index.html")) {
    event.respondWith(openPage(event));
    return;
  }
  if (url.origin === self.location.origin && (url.pathname === "/icon-192.png" || url.pathname === "/icon-512.png")) {
    event.respondWith(caches.match(request).then(r => r || fetch(request)));
    return;
  }
  if (isLib(url) || /^\/npm\/@tabler\/icons-webfont@/.test(url.pathname) && url.hostname === "cdn.jsdelivr.net") {
    event.respondWith(libFile(event));
  }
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
