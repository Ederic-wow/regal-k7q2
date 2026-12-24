/* Service Worker: App-Dateien offline (Cache je Version), data.enc immer zuerst aus dem Netz, sonst aus dem Cache. */
const VERSION = '20261224-d7befc3ae0';
const SHELL = 'spieleregal-app-' + VERSION;
const DATA = 'spieleregal-daten';
const FILES = ['./', 'index.html', 'app.js', 'partien.js', 'wertung.js', 'joker.js', 'jahr.js', 'regalwert.js', 'foto.js', 'aenderungen.js', 'abgaenge.js', 'detail.js', 'wuerfel.js', 'wuerfel-gl.js', 'three/three.module.min.js', 'three/three.core.js', 'three/RoomEnvironment.js', 'heute.js', 'regal3d.js', 'regal3d-gl.js', 'bericht.js', 'app.css', 'd3.min.js', 'manifest.webmanifest',
  'icons/icon-32.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png'];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('spieleregal-app-') && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  /* Verschlüsselte Daten (data.enc, plays.enc, abgaenge.enc): Netz zuerst (Updates kommen sofort an), offline aus dem Cache */
  const encName = ['data.enc', 'plays.enc', 'abgaenge.enc', 'aenderungen.enc'].find((n) => url.pathname.endsWith('/' + n));
  if (encName) {
    ev.respondWith((async () => {
      const cache = await caches.open(DATA);
      try {
        const res = await fetch(req, {cache: 'no-cache'});
        if (res.ok) { await cache.put(encName, res.clone()); return res; }
        if (res.status === 404) { await cache.delete(encName); return res; }
        return (await cache.match(encName)) || res;
      } catch (e) {
        const hit = await cache.match(encName);
        if (hit) return hit;
        throw e;
      }
    })());
    return;
  }

  /* App-Dateien: aus dem Versions-Cache, sonst Netz; Seitenaufrufe fallen offline auf index.html zurück */
  ev.respondWith((async () => {
    const cache = await caches.open(SHELL);
    const hit = await cache.match(req, {ignoreSearch: req.mode === 'navigate'});
    if (hit) return hit;
    try {
      return await fetch(req);
    } catch (e) {
      if (req.mode === 'navigate') { const idx = await cache.match('index.html'); if (idx) return idx; }
      throw e;
    }
  })());
});
