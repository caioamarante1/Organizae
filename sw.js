/* Modo offline: guarda os arquivos do app no aparelho.
 * Busca primeiro na rede, para pegar atualizações; sem internet (ou com ela lenta demais), usa a cópia guardada.
 * Criou um arquivo novo? Inclua em FILES (o teste avisa se faltar) e aumente a versão. */
const CACHE = 'organizae-v17';
const WAIT = 3000;
const FILES = [
  './',
  'index.html',
  'manifest.json',
  'css/app.css',
  'css/base.css',
  'fonts/figtree.woff2',
  'fonts/gabarito.woff2',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
  'icons/maskable-512.png',
  'js/engine.js',
  'js/main.js',
  'js/parsers.js',
  'js/quickadd.js',
  'js/state.js',
  'js/ui/forms.js',
  'js/ui/icons.js',
  'js/ui/importer.js',
  'js/ui/occ.js',
  'js/ui/profile.js',
  'js/ui/quick.js',
  'js/ui/security.js',
  'js/ui/shell.js',
  'js/util.js',
  'js/yield.js',
  'js/views/agenda.js',
  'js/views/analise.js',
  'js/views/carteira.js',
  'js/views/inicio.js',
];

self.addEventListener('install', ev => {
  const fresh = FILES.map(url => new Request(url, { cache: 'reload' }));
  ev.waitUntil(
    caches
      .open(CACHE)
      .then(c => c.addAll(fresh))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', ev => {
  const cleanup = async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  };
  ev.waitUntil(cleanup());
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  const network = fetch(request, { cache: 'no-cache' }).then(async res => {
    if (res.ok) await cache.put(request, res.clone());
    return res;
  });
  const saved = await cache.match(request, { ignoreSearch: true });
  if (!saved) return network;
  const slow = new Promise(resolve => {
    setTimeout(() => resolve(saved), WAIT);
  });
  return Promise.race([network.then(res => (res.ok ? res : saved)).catch(() => saved), slow]);
}

self.addEventListener('fetch', ev => {
  const sameOrigin = new URL(ev.request.url).origin === location.origin;
  if (ev.request.method === 'GET' && sameOrigin) ev.respondWith(respond(ev.request));
});
