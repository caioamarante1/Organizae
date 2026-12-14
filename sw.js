// Service worker: guarda os arquivos do app para funcionar offline.
// Ao mudar qualquer arquivo, aumente a versão abaixo para o iPhone baixar a nova versão.
const CACHE = 'organizae-v10';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'parsers.js', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // Rede primeiro (pega atualizações), cache como reserva quando offline.
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
