// Service worker: shows push notifications, opens the app when one is tapped, and keeps the
// officer's home page and the app's code on the phone so it still opens with no signal
// (clock-ins made offline are saved and sent later by the page itself). Same for the incident form.
const CACHE = "elite-rota-v3";
const OFFLINE_PAGES = ["/me"];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

// Keep a blank incident form ready, plus the code it needs. ?offline=1 leaves the officer's past reports out of the copy.
self.addEventListener("message", (event) => {
  if (event.data === "save-incident-form") event.waitUntil(saveIncidentForm().catch(() => {}));
});
async function saveIncidentForm() {
  const res = await fetch("/me/incidents?offline=1");
  if (!res.ok || res.redirected) return;
  const html = await res.clone().text();
  const cache = await caches.open(CACHE);
  const files = new Set(html.match(/\/_next\/static\/[^"\\]+/g));
  await Promise.all([...files].map(async (f) => (await cache.match(f)) || cache.add(f)));
  await cache.put("/me/incidents", res);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Signing out: forget the saved page
  if (req.method === "POST" && url.pathname === "/auth/signout") {
    event.waitUntil(caches.delete(CACHE));
    return;
  }
  if (req.method !== "GET") return;

  // App code and icons never change once published: keep a copy.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // The app's icon opens "/", which can't look up who's signed in without signal: go to the officer's home page
  if (req.mode === "navigate" && url.pathname === "/") {
    event.respondWith(fetch(req).catch(() => Response.redirect("/me")));
    return;
  }

  if (req.mode === "navigate" && url.pathname === "/me/incidents") {
    event.respondWith(fetch(req).catch(() => caches.match("/me/incidents").then((hit) => hit || Response.error())));
    return;
  }

  // Officer home page: always try the network first, fall back to the last copy when offline.
  if (req.mode === "navigate" && OFFLINE_PAGES.includes(url.pathname)) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(url.pathname, copy)); }
        return res;
      }).catch(() => caches.match(url.pathname).then((hit) => hit || Response.error())),
    );
  }
});

self.addEventListener("push", (event) => {
  let data = { title: "Elite Rota", body: "", url: "/me" };
  try { data = { ...data, ...event.data.json() }; } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon.svg",
      data: { url: data.url, shiftId: data.shiftId },
      actions: Array.isArray(data.actions) ? data.actions : [],
      requireInteraction: data.urgent === true || (Array.isArray(data.actions) && data.actions.length > 0),
      // A repeat with the same tag replaces the last one but still makes a noise
      ...(data.tag ? { tag: data.tag, renotify: true } : {}),
      ...(data.urgent ? { vibrate: [500, 200, 500, 200, 500] } : {}),
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = data.url || "/me";
  // "Yes, on time" on the 2-hour attendance check: answer straight from the notification.
  if (event.action === "yes" && data.shiftId) {
    event.waitUntil(
      fetch("/api/attendance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shiftId: data.shiftId, reply: "yes" }),
      }).then((res) => {
        if (!res.ok || res.redirected) throw new Error("failed");
        return self.registration.showNotification("Thanks, you're confirmed", {
          body: "The office knows you'll be there on time.", icon: "/icons/icon-192.png", badge: "/icons/icon.svg", data: { url: "/me" },
        });
      }).catch(() => openApp("/me#check")),
    );
    return;
  }
  // "I'm safe" on a check call: same again. If it can't be sent, open the app so they can see it wasn't.
  if (event.action === "safe" && data.shiftId) {
    event.waitUntil(
      fetch("/api/check-call", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shiftId: data.shiftId }),
      }).then((res) => {
        if (!res.ok || res.redirected) throw new Error("failed");
        return self.registration.showNotification("Check call made", {
          body: "Thanks. The office knows you're safe.", icon: "/icons/icon-192.png", badge: "/icons/icon.svg", data: { url: "/me" },
        });
      }).catch(() => openApp("/me#check-call")),
    );
    return;
  }
  event.waitUntil(openApp(url));
});

function openApp(url) {
  return self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    });
}
