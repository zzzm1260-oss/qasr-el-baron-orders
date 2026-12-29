/* Service worker: طلبات قصر البارون
   Keeps the app shell and the Cairo font available offline. Bump VERSION to ship a new cache. */
var VERSION = "v5";
var CACHE = "qasr-el-baron-" + VERSION;
var FONT_CSS = "https://fonts.googleapis.com/css2?family=Cairo:wght@500;700;900&display=swap";
var FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
var CORE = [
  "./",
  "./index.html",
  "./firebase-app-compat.js",
  "./firebase-auth-compat.js",
  "./firebase-firestore-compat.js",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png",
  "./favicon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil((async function () {
    var cache = await caches.open(CACHE);
    // One failed file must never block the install.
    await Promise.all(CORE.map(function (url) {
      return cache.add(new Request(url, { cache: "reload" })).catch(function () {});
    }));
    // Cache the Google Fonts stylesheet plus the font files it points at.
    try {
      var res = await fetch(FONT_CSS, { mode: "cors" });
      if (res && res.ok) {
        await cache.put(FONT_CSS, res.clone());
        var css = await res.text();
        var urls = [];
        var re = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g;
        var m;
        while ((m = re.exec(css))) urls.push(m[1]);
        await Promise.all(urls.filter(function (u, i) { return urls.indexOf(u) === i; }).map(function (u) {
          return cache.add(new Request(u, { mode: "cors" })).catch(function () {});
        }));
      }
    } catch (e) {}
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin && FONT_HOSTS.indexOf(url.hostname) === -1) return;

  // Pages: try the network first, so a new deploy appears as soon as the phone is online.
  if (req.mode === "navigate") {
    event.respondWith((async function () {
      try {
        // no-store: skip the browser HTTP cache so a new deploy shows up on the first open
        var fresh = await fetch(req, { cache: "no-store" });
        var cache = await caches.open(CACHE);
        cache.put("./index.html", fresh.clone()).catch(function () {});
        return fresh;
      } catch (e) {
        var c = await caches.open(CACHE);
        return (await c.match(req, { ignoreSearch: true })) ||
               (await c.match("./index.html")) ||
               (await c.match("./")) ||
               new Response("<h1>غير متصل</h1>", { headers: { "Content-Type": "text/html; charset=utf-8" }, status: 503 });
      }
    })());
    return;
  }

  // Everything else (fonts, icons, manifest): serve the cache, refresh it in the background.
  event.respondWith((async function () {
    var cache = await caches.open(CACHE);
    var cached = await cache.match(req, { ignoreSearch: FONT_HOSTS.indexOf(url.hostname) !== -1 });
    var network = fetch(req).then(function (res) {
      if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone()).catch(function () {});
      return res;
    }).catch(function () { return null; });
    if (cached) return cached;
    var fresh = await network;
    if (fresh) return fresh;
    return new Response("", { status: 504, statusText: "offline" });
  })());
});
