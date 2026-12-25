/* ── maiaeconomias — service worker ──────────────────────
   Cacheia o app (shell) pra abrir offline e rápido.
   Chamadas ao Supabase (dados/login) nunca são cacheadas. */

const CACHE = 'maiaeconomias-v26';
const SDK = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
const LOCAL = [
  './', 'index.html', 'style.css',
  'config.js', 'store.js', 'app.js',
  'manifest.webmanifest', 'icon.svg?v=2',
  'icon-192.png?v=2', 'icon-512.png?v=2', 'apple-touch-icon.png?v=2',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(LOCAL.map(u => new Request(u, { cache: 'reload' })));
    try { await c.add(SDK); } catch (_) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;            // escrita (POST/PATCH) sempre rede
  if (url.hostname.endsWith('supabase.co')) return;  // dados e login sempre rede

  // SDK do CDN: imutável, cache-first
  if (url.hostname.endsWith('jsdelivr.net')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res;
    })));
    return;
  }

  // app (mesmo domínio): network-first, cache só como fallback offline.
  // Garante que a versão nova aparece assim que estiver online.
  // do próprio site, sempre confere com o servidor (sem isso o navegador segura a versão velha por até 10 min)
  const req = url.origin === self.location.origin ? new Request(e.request.url, { cache: 'no-cache' }) : e.request;
  e.respondWith(
    fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || caches.match('index.html')))
  );
});
