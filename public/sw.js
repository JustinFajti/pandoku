/* Offline-Modus und schnelles Laden.
 * Dateien mit ?v=… ändern sich nie (neue Version = neue Adresse): sie kommen sofort aus dem Speicher.
 * Die Seite selbst kommt aus dem Netz, damit Updates ankommen; ist das Netz langsam oder weg, aus dem Speicher. */
var V = '87';
var CACHE = 'pandoku-v' + V;
var FILES = ['/', '/css/style.css?v=' + V, '/js/engine.js?v=' + V, '/js/app.js?v=' + V, '/js/worker.js?v=' + V, '/js/mascot.js?v=' + V, '/js/music.js?v=' + V,
  '/js/preview-levels.json?v=' + V, '/manifest.webmanifest?v=27', '/icons/icon.svg?v=27', '/icons/icon-192.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function put(req, res) {
  if (res && res.ok && res.type === 'basic') { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
  return res;
}
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.indexOf('/api/') === 0) return;
  if (req.mode === 'navigate') {
    // Netz zuerst, aber höchstens 3 Sekunden warten
    e.respondWith(new Promise(function (resolve) {
      var done = false;
      function fallback() { caches.match(req).then(function (hit) { return hit || caches.match('/'); }).then(function (hit) { if (hit && !done) { done = true; resolve(hit); } }); }
      var timer = setTimeout(fallback, 3000);
      fetch(req).then(function (res) { clearTimeout(timer); put(req, res); if (!done) { done = true; resolve(res); } })
        .catch(function () { clearTimeout(timer); fallback(); setTimeout(function () { if (!done) { done = true; resolve(Response.error()); } }, 1500); });
    }));
    return;
  }
  if (url.searchParams.has('v')) {
    // feste Version: aus dem Speicher, sonst einmal holen
    e.respondWith(caches.match(req).then(function (hit) { return hit || fetch(req).then(function (res) { return put(req, res); }); }));
    return;
  }
  // Rest (Symbole, Rechtliches): sofort aus dem Speicher, im Hintergrund auffrischen
  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (res) { return put(req, res); }).catch(function () { return hit; });
    return hit || net;
  }));
});
