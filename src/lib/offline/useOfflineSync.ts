'use client'

import { useEffect, useState } from 'react'
import { backoffDelayMs } from './backoff'
import { listQueuedOrders, type QueuedStaffOrder } from './queue'
import { sendQueuedOrders } from './sync'

export type OfflineSyncStatus = {
  pending: QueuedStaffOrder[]
  /** True once an attempt has actually failed to reach the server (not just that something is queued). */
  offline: boolean
}

/**
 * Drives the offline order queue: tries to send on mount, when the tab gets focus or the
 * network comes back, and on a timer the rest of the time — waiting longer after each
 * consecutive failure to reach the server. Never gated on navigator.onLine alone: every
 * attempt is a real request, and only its outcome decides the next wait.
 */
export function useOfflineSync(): OfflineSyncStatus {
  const [pending, setPending] = useState<QueuedStaffOrder[]>([])
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    let cancelled = false
    let consecutiveFailures = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let running = false

    async function refreshPending() {
      const list = await listQueuedOrders()
      if (!cancelled) setPending(list)
    }

    function scheduleNext() {
      if (timer) clearTimeout(timer)
      timer = setTimeout(runSync, backoffDelayMs(consecutiveFailures))
    }

    async function runSync() {
      if (running || cancelled) return
      running = true
      try {
        const result = await sendQueuedOrders()
        if (!result.skipped) {
          consecutiveFailures = result.networkDown ? consecutiveFailures + 1 : 0
          if (!cancelled) setOffline(result.networkDown)
        }
        await refreshPending()
      } finally {
        running = false
        if (!cancelled) scheduleNext()
      }
    }

    refreshPending()
    runSync()

    const onTrigger = () => runSync()
    window.addEventListener('online', onTrigger)
    window.addEventListener('focus', onTrigger)
    document.addEventListener('visibilitychange', onTrigger)

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('online', onTrigger)
      window.removeEventListener('focus', onTrigger)
      document.removeEventListener('visibilitychange', onTrigger)
    }
  }, [])

  return { pending, offline }
}
