// Registers the app-shell service worker, and lets sign-out drop its cached pages so the
// next person signing in on this device never sees a previous staff member's cached screen.
// Never touches IndexedDB: the order queue and snapshots survive every call here.

export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Offline on first load, or the browser refused it: the app still works online.
  })
}

export async function clearCachedPages(): Promise<void> {
  if (typeof caches === 'undefined') return
  const names = await caches.keys()
  await Promise.all(names.filter((name) => name.startsWith('casheir-shell-')).map((name) => caches.delete(name)))
}
