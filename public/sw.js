/* Kitty offline support: the app shell is cached so the diary opens without internet.
   Pages are fetched network-first, so a new version shows up as soon as you are online. */
const CACHE = 'kitty-v15'
const SHELL = ['./', './index.html', './manifest.webmanifest', './apple-touch-icon.png', './icon-192.png', './icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Live exchange rates must always be fresh: never cache them.
  if (url.hostname === 'api.nbp.pl') return
  // Fonts: cache-first.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok || res.type === 'opaque') await c.put(req, res.clone())
        return res
      }),
    )
    return
  }
  if (url.origin !== self.location.origin) return
  // Own files: network-first, cache fallback (offline).
  // cache:'no-cache' makes the browser re-check the server, so a fresh deploy is picked up at once.
  e.respondWith(
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? './index.html' : req, copy))
        }
        return res
      })
      .catch(async () => (await caches.match(req.mode === 'navigate' ? './index.html' : req)) || (await caches.match('./index.html'))),
  )
})
