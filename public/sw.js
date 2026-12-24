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

// Weak internet (a real server, just a slow one) must not make a page wait indefinitely before
// it falls back to its last cached copy — a timeout here is read the same as a dropped
// connection, never as "this page doesn't exist" (B8 review point 6).
const NETWORK_TIMEOUT_MS = 4000

async function networkFirstWithCacheFallback(request) {
  try {
    const response = await fetch(request, { signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS) })
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME)
      cache.put(request, response.clone())
    }
    return response
  } catch {
    const cached = await caches.match(request)
    if (cached) return cached
    // Nothing saved to show instead: a slow page is better than an error page, so wait for it.
    // With no connection at all this fails at once, as before.
    return fetch(request)
  }
}
