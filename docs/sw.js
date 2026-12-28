// Everything the editor needs is stored at install time, so it opens with no network.
const CACHE = 'cv-editor-2-4b4d57824165';
const OLD = /^cv-editor-(?!2-)/; // caches of editors that could not open a link with a CV in it
const FILES = ['./', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const ks = (await caches.keys()).filter((k) => k.startsWith('cv-editor-') && k !== CACHE);
  await Promise.all(ks.map((k) => caches.delete(k)));
  await self.clients.claim();
  // Such an editor is on screen and ignored the link: load the page again, now with this version.
  if (ks.some((k) => OLD.test(k))) for (const c of await self.clients.matchAll({ type: 'window' })) if (c.url.includes('#cv=')) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
