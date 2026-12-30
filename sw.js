// Works offline after the first visit. Raise V when files in data/, model/ or vendor/ change.
const V = 'warsh-3', SHELL = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/app.js', 'js/quran.js', 'js/tracker.js', 'js/listen.js', 'js/asr-worker.js', 'js/player.js', 'js/store.js', 'data/quran.json', 'data/warsh.woff2', 'icons/180.png', 'icons/192.png', 'icons/512.png', 'vendor/ort.wasm.bundle.min.mjs', 'model/files-3.json', 'model/tokens.txt'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('warsh-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url); if (r.method !== 'GET') return;
  if (u.pathname.endsWith('.bin')) return; // js/asr-worker.js keeps the speech files itself
  const timing = u.hostname === 'www.mp3quran.net' && u.pathname.includes('ayat_timing');
  if (u.origin !== location.origin && !timing) return; // recitations go straight to the network
  const heavy = timing || /\/(model|vendor|data|icons)\//.test(u.pathname);
  e.respondWith(caches.open(V).then(async c => {
    const hit = await c.match(r, { ignoreSearch: !timing });
    if (heavy && hit) return hit;
    try { const n = await fetch(r); if (n.ok && n.status === 200) e.waitUntil(c.put(r, n.clone()).catch(() => { })); return n; } catch (x) { if (hit) return hit; throw x; }
  }));
});
