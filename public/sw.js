// Casheir service worker: lets a staff screen that was opened once reopen with no
// connection. It only ever caches the app shell (pages, scripts, styles, icons) — never an
// `/api/*` answer, which must always be live or explicitly absent, never silently stale. It
// never touches IndexedDB, so a new version of this file can never delete a queued order.

const CACHE_PREFIX = 'casheir-shell-'
const CACHE_NAME = CACHE_PREFIX + 'v1'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
      await self.clients.claim()
    })()
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return // Never cache or intercept a mutation.

  const url = new URL(request.url)
  if (url.pathname.startsWith('/api/')) return // Always live, never served from a cache.

  event.respondWith(networkFirstWithCacheFallback(request))
})

async function networkFirstWithCacheFallback(request) {
  try {
    const response = await fetch(request)
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME)
      cache.put(request, response.clone())
    }
    return response
  } catch {
    const cached = await caches.match(request)
    if (cached) return cached
    throw new Error('offline and nothing cached for this request')
  }
}
