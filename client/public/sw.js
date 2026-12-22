// The "no connection" page and the logo are stored at install. Static files are then
// served from the phone (Story 34); pages and the API are always fetched fresh.
const SHELL_CACHE = "batka-shell-v2";
const STATIC_CACHE = "batka-static-v1";
const STATIC_LIMIT = 80;
// Hashed build files never change under the same name, so the stored copy is always right.
const HASHED = /^\/assets\//;
// These keep their names, so the stored copy is shown and refreshed in the background.
const REFRESHED = /^\/(batka-logo(-blue)?\.png|icon-[\w-]+\.png|apple-touch-icon\.png|splash\/[\w.-]+\.png|favicon\.ico)$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(["/offline.html", "/batka-logo.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const keep = [SHELL_CACHE, STATIC_CACHE];
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => !keep.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function remember(request, response) {
  if (!response.ok || response.type !== "basic") return;
  const cache = await caches.open(STATIC_CACHE);
  await cache.put(request, response);
  const keys = await cache.keys();
  // Oldest first: drop the oldest files once past the limit.
  for (const old of keys.slice(0, Math.max(0, keys.length - STATIC_LIMIT))) await cache.delete(old);
}

async function fromPhone(request, refresh) {
  const cached = await caches.match(request);
  if (cached) {
    if (refresh) fetch(request).then((res) => remember(request, res.clone())).catch(() => {});
    return cached;
  }
  const response = await fetch(request);
  await remember(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method === "GET" && request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
    return;
  }
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (HASHED.test(url.pathname)) event.respondWith(fromPhone(request, false));
  else if (REFRESHED.test(url.pathname)) event.respondWith(fromPhone(request, true));
});
self.addEventListener("push", (event) => {
  let payload = { title: "بتكه — إشعار جديد", body: "لديك تحديث جديد على طلبك" };
  try {
    if (event.data) payload = event.data.json();
  } catch {
    // Use default payload
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      dir: "rtl",
      lang: "ar",
      vibrate: [250, 100, 250, 100, 350],
      requireInteraction: true,
      // The open app shows the same notice under this tag, so it appears once.
      tag: payload.id,
      data: { url: payload.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const same = clients.find((c) => new URL(c.url).pathname === url);
      return same ? same.focus() : self.clients.openWindow(url);
    }),
  );
});
