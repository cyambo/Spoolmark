/*
 * Spoolmark's offline copy: the built site, kept in the browser so it opens
 * without a connection. Only files from Spoolmark's own address are handled.
 *
 * The build fills in BUILD with the site's files (vite.config.ts). Hashed
 * files under assets/ never change, so the kept copy is used; everything else
 * is fetched fresh and the kept copy is only for when that fails.
 *
 * A new version waits until every tab of the old one has closed (no
 * skipWaiting), so an open page never has its files swapped under it.
 */
const BUILD = { version: 'dev', files: [] } // replaced at build
const PREFIX = 'spoolmark-app-'
const CACHE = PREFIX + BUILD.version

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Past the HTTP cache: a stale copy there must not be kept as this build's.
      .then((cache) => cache.addAll(BUILD.files.map((f) => new Request(f, { cache: 'reload' })))),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))),
      ),
  )
})

async function respond(request) {
  const cache = await caches.open(CACHE)
  const kept = () => cache.match(request, { ignoreSearch: true, ignoreVary: true })
  if (new URL(request.url).pathname.includes('/assets/')) {
    const hit = await kept()
    if (hit) return hit
  }
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(request, response.clone()).catch(() => undefined)
    return response
  } catch (error) {
    const hit =
      (await kept()) ??
      (request.mode === 'navigate' ? await cache.match('./index.html', { ignoreVary: true }) : undefined)
    if (hit) return hit
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  event.respondWith(respond(request))
})
