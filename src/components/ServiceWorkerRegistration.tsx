'use client'

import { useEffect } from 'react'
import { registerServiceWorker } from '../lib/offline/serviceWorker'

/** Mounted once, in the root layout, so every route gets the offline app shell. */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    registerServiceWorker()
  }, [])

  return null
}
