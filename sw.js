// Chessnet service worker — stability update v6.
// Always prefer the current network response. Use cached files only when offline.
const CACHE = "chessnet-app-v6";
const FILES = "chessnet-files-v2";

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(["/", "/icon-192.png", "/icon-512.png"]))
      .catch(() => {})
  );
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key =>
        (key.startsWith("chessnet-app-") && key !== CACHE) ||
        (key.startsWith("chessnet-files-") && key !== FILES)
      )
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Only cache the fixed, public assets used by the app shell.
// Supabase and Lichess requests always go directly to the network.
function isAppFile(url) {
  if (url.origin === self.location.origin) {
    return url.pathname === "/icon-192.png" ||
      url.pathname === "/icon-512.png";
  }

  return (
    url.hostname === "cdn.jsdelivr.net" &&
    /^\/npm\/(@supabase\/supabase-js@|@tabler\/icons-webfont@)/.test(url.pathname)
  ) || (
    url.hostname === "cdnjs.cloudflare.com" &&
    url.pathname.startsWith("/ajax/libs/chess.js/")
  );
}

async function openPage(request) {
  const cache = await caches.open(CACHE);

  try {
    // Do not deliberately show an old page while waiting for a newer one.
    const response = await fetch(request, { cache: "no-store" });
    const type = response.headers.get("content-type") || "";

    if (!response.ok || response.redirected || !type.includes("text/html")) {
      throw new Error("The latest Chessnet page was not available.");
    }

    // Keep one canonical offline copy, regardless of / or /index.html.
    await cache.put("/", response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match("/");
    if (saved) return saved;

    return new Response(
      "Chessnet is offline and no saved app page is available. Check your internet connection and try again.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }
}

async function appFile(request) {
  const cache = await caches.open(FILES);
  const key = request.url;

  try {
    // Network-first prevents a stale library file surviving an app update.
    const response = await fetch(request, {
      mode: "cors",
      credentials: "omit",
      cache: "no-store"
    });

    if (response.ok && response.type !== "opaque") {
      await cache.put(key, response.clone());
    }
    return response;
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    return fetch(request);
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (
    request.mode === "navigate" &&
    url.origin === self.location.origin &&
    (url.pathname === "/" || url.pathname === "/index.html")
  ) {
    event.respondWith(openPage(request));
    return;
  }

  if (isAppFile(url)) {
    event.respondWith(appFile(request));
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
