// Everything the editor needs is stored at install time, so it opens with no network.
const BUILD = 'db4b37b5f255', CACHE = 'cv-editor-3-' + BUILD;
const SELF_UPDATING = /^cv-editor-3-/; // pages from these caches move to a new version by themselves, when nothing is being typed
const FILES = ['./', 'app.js?v=' + BUILD, 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const ks = (await caches.keys()).filter((k) => k.startsWith('cv-editor-') && k !== CACHE);
  await Promise.all(ks.map((k) => caches.delete(k)));
  await self.clients.claim();
  // Older editors only showed a short message about a new version. They save on leaving, so they are loaded again here.
  if (ks.some((k) => !SELF_UPDATING.test(k))) for (const c of await self.clients.matchAll({ type: 'window' })) {
    // Safari takes the same address with a # part for a jump within the page and does not load it, so the address differs.
    const u = new URL(c.url); u.searchParams.set('new', BUILD);
    c.navigate(u.href).catch(() => {});
  }
})()));
/** With a connection the page is always the newest one; without it, or when it is slow, the stored one. */
async function page() {
  const kept = () => caches.open(CACHE).then((c) => c.match('./'));
  if (self.navigator.onLine === false) return (await kept()) || fetch('./');
  const fresh = fetch('./', { cache: 'no-cache' }).then((r) => (r.ok ? r : Promise.reject(r)));
  const slow = new Promise((ok) => setTimeout(ok, 2500)).then(kept).then((r) => r || fresh);
  return Promise.race([fresh, slow]).catch(async () => (await kept()) || Response.error());
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  if (e.request.mode === 'navigate') { e.respondWith(page()); return; }
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request)) || fetch(e.request)));
});
self.addEventListener('message', (e) => { if (e.data === 'build') e.ports[0].postMessage(BUILD); });
