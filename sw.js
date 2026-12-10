/* Rawash service worker: keeps the app shell and the menu on the phone so the
 * app opens (and still shows the menu) with no connection. The payment Worker
 * and EasyKash are other origins and are never cached. */
var CACHE = 'rawash-v28';

// Without these the app cannot start, so a failure here should fail the install.
var CORE = ['./', 'index.html', 'style.css', 'app.js', 'pay-config.js', 'manifest.webmanifest', 'status.html'];

// Needed for a useful offline menu, but a hiccup here must not stop the install:
// whatever misses now gets cached the first time it is fetched.
var REST = [
  'menu.json', 'areas.js', 'areageo.js',
  'icon-192.png', 'icon-512.png', 'maskable-192.png', 'maskable-512.png', 'apple-touch-icon.png',
  'hero.jpg', 'p4.jpg', 'p2.jpg', 'p22.jpg', 'p9.jpg', 'p25.jpg',
  'tahrir.html', 'malaha.html', 'salam.html',
  'kitchen-salam.html', 'kitchen-tahrir.html', 'kitchen-malaha.html'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(CORE).then(function () {
      return Promise.all(REST.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function keep(req, res) {
  if (res && res.ok) {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
  }
  return res;
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return; // payment Worker / EasyKash / Maps stay out of the cache
  // Order status and the kitchen board must never come from the cache.
  if (url.pathname.indexOf('/api/') === 0 || url.pathname.indexOf('/worker/') === 0) return;

  // Opening the app, including the home-screen start_url with ?source=pwa:
  // network first, then the cached shell.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (r) { return keep(req, r); }).catch(function () {
      return caches.match('index.html').then(function (m) { return m || caches.match('./'); });
    }));
    return;
  }

  // Prices and the payment URL: network first so they are never stale for long,
  // the cached copy only as the offline fallback.
  if (url.pathname.slice(-10) === '/menu.json' || url.pathname.slice(-14) === '/pay-config.js') {
    e.respondWith(fetch(req).then(function (r) { return keep(req, r); }).catch(function () {
      return caches.match(req);
    }));
    return;
  }

  // Everything else: cached copy straight away, refreshed in the background.
  e.respondWith(caches.match(req).then(function (m) {
    var net = fetch(req).then(function (r) { return keep(req, r); }).catch(function () { return m; });
    return m || net;
  }));
});
