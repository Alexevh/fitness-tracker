/* Service worker: guarda la app en caché para que funcione sin conexión.
   Estrategia: responde desde la caché y actualiza en segundo plano. Solo archivos propios. */
const PREFIX = 'avance-';
const CACHE = PREFIX + 'v27';
const ASSETS = ['./', './index.html', './css/styles.css', './js/utils.js', './js/rewards.js', './js/walk.js', './js/walkrelief.js', './js/walkmap.js', './js/rpg.js', './js/store.js', './js/analytics.js',
  './js/charts.js', './js/rpgview.js', './js/hub-client.iife.js', './js/hub.js', './js/app.js', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
// Las cachés se comparten con las otras apps de alexevh.github.io: solo se borran las propias.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    if (cached) { e.waitUntil(network); return cached; }
    const res = await network;
    return res || (req.mode === 'navigate' ? cache.match('./index.html') : Response.error());
  }));
});
