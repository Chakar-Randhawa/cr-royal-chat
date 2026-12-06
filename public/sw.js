/**
 * CR Royal Chat — Service Worker
 *
 * Deliberately hand-written, no Workbox — this app's caching needs are
 * simple enough (a handful of strategies) that a build-time-generated
 * SW would add opacity without adding capability. Bump CACHE_VERSION
 * on any change to this file's caching behavior so old clients don't
 * get stuck serving a stale strategy from a previous version's cache.
 */

const CACHE_VERSION = "v1";
const CACHE_NAME = `cr-royal-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";

// Only truly static, build-independent assets belong here. Next.js's
// hashed JS/CSS bundle filenames change on every deploy and can't be
// known ahead of time by a hand-written SW without a build step —
// those are instead picked up opportunistically by the runtime
// stale-while-revalidate handler below as the user navigates.
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

const STATIC_ASSET_EXTENSIONS = /\.(?:js|css|png|jpg|jpeg|svg|webp|gif|woff2?|ttf)$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      // Activate this version immediately rather than waiting for all
      // tabs running the old version to close — paired with
      // clients.claim() in activate below.
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name.startsWith("cr-royal-") && name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}

/**
 * Network-first: try the network, fall back to cache on failure. Used
 * for navigations (the page shell) and same-origin API GETs, where
 * freshness matters more than speed and a stale cached copy is only
 * acceptable as a last resort when there's genuinely no connection.
 */
async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) return fallback;
    }
    throw err;
  }
}

/**
 * Stale-while-revalidate: serve the cached copy immediately if one
 * exists (fast repeat loads), and refresh the cache in the background
 * for next time. Used for static, content-hashed assets where "one
 * request behind" is imperceptible to the user.
 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkFetch = fetch(request)
    .then((response) => {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);

  return cached || (await networkFetch) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only ever intercept GET — mutations must always hit the network
  // directly so we never serve a cached response for, or silently
  // swallow, a POST/PATCH/DELETE.
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never intercept cross-origin requests (Supabase, Ably, GeoJS,
  // etc.) — those carry auth state and realtime connections that must
  // always go straight to the network, never through this cache.
  if (!isSameOrigin(url)) return;

  // Document navigations: network-first with the offline shell as the
  // final fallback if there's no cached copy of this exact page.
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, OFFLINE_URL));
    return;
  }

  // Same-origin API routes: network-first, no offline fallback beyond
  // whatever was previously cached for that exact request — there's
  // no sensible generic fallback for a failed mutgation-adjacent GET,
  // and returning a stale attachment/profile read is safer than
  // returning nothing.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Static, content-hashed assets: stale-while-revalidate.
  if (STATIC_ASSET_EXTENSIONS.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Everything else (e.g. RSC payload requests) — let the network
  // handle it natively without interception.
});

// =====================================================================
// Push notifications
// =====================================================================
self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch (err) {
    payload = { title: "CR Royal Chat", body: event.data.text() };
  }

  const title = payload.title || "CR Royal Chat";
  const options = {
    body: payload.body || "You have a new message.",
    icon: payload.icon || "/icons/notification-icon-192.png",
    badge: payload.badge || "/icons/badge-96.png",
    tag: payload.tag || (payload.roomId ? `room-${payload.roomId}` : undefined),
    // Collapses rapid-fire notifications from the same room into one,
    // instead of stacking a dozen separate banners.
    renotify: Boolean(payload.tag || payload.roomId),
    data: {
      url: payload.url || (payload.roomId ? `/dashboard/chat/${payload.roomId}` : "/dashboard/chat"),
      roomId: payload.roomId || null,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const notificationData = event.notification.data || {};
  const targetUrl = notificationData.url || "/dashboard/chat";

  // Let any open tab know this notification was interacted with, so
  // e.g. the room list can clear its unread dot immediately instead
  // of waiting for that tab's own realtime/read-receipt round trip.
  if (typeof BroadcastChannel !== "undefined" && notificationData.roomId) {
    try {
      const syncChannel = new BroadcastChannel("cr-royal-tab-sync");
      syncChannel.postMessage({
        type: "notification-received",
        roomId: notificationData.roomId,
        title: event.notification.title || "",
        body: (event.notification.options && event.notification.options.body) || "",
      });
      syncChannel.close();
    } catch (err) {
      // BroadcastChannel construction can fail in some restricted
      // contexts — never let that block opening the target chat.
    }
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        const clientUrl = new URL(client.url);
        if (clientUrl.pathname === targetUrl && "focus" in client) {
          return client.focus();
        }
      }
      // No matching tab open — try focusing any app window and
      // navigating it, falling back to opening a fresh one.
      if (clientList.length > 0 && "focus" in clientList[0]) {
        return clientList[0].focus().then(() => {
          if ("navigate" in clientList[0]) {
            return clientList[0].navigate(targetUrl);
          }
        });
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
