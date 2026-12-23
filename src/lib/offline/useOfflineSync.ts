'use client'

import { useEffect, useRef, useState } from 'react'
import { backoffDelayMs } from './backoff'
import { listQueuedOrders, type QueuedStaffOrder } from './queue'
import { listQueuedCollects, type QueuedCollect } from './collectQueue'
import { listQueuedTillActions, type QueuedTillAction } from './tillActionQueue'
import { sendQueuedCollects, sendQueuedOrders, sendQueuedTillActions } from './sync'

export type OfflineSyncStatus = {
  pending: QueuedStaffOrder[]
  /** Pickup actions (B6) waiting to reach the server — a waiter's own order, marked picked up
   *  on their phone, not yet confirmed. */
  pendingCollects: QueuedCollect[]
  /** Pay/hand-over actions (B8) on an order already on the server, taken at the till while
   *  offline, not yet confirmed. */
  pendingTillActions: QueuedTillAction[]
  /** True once an attempt has actually failed to reach the server (not just that something is queued). */
  offline: boolean
  /** Re-reads the queues immediately and tries a send right away, instead of waiting for the
   *  next timer tick — so a just-queued order or pickup shows up on screen at once. */
  refresh: () => void
}

/**
 * Drives the offline order queue: tries to send on mount, when the tab gets focus or the
 * network comes back, and on a timer the rest of the time — waiting longer after each
 * consecutive failure to reach the server. Never gated on navigator.onLine alone: every
 * attempt is a real request, and only its outcome decides the next wait.
 */
export function useOfflineSync(): OfflineSyncStatus {
  const [pending, setPending] = useState<QueuedStaffOrder[]>([])
  const [pendingCollects, setPendingCollects] = useState<QueuedCollect[]>([])
  const [pendingTillActions, setPendingTillActions] = useState<QueuedTillAction[]>([])
  const [offline, setOffline] = useState(false)
  const runSyncRef = useRef<() => void>(() => {})

  useEffect(() => {
    let cancelled = false
    let consecutiveFailures = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    let running = false

    async function refreshPending() {
      const [orders, collects, tillActions] = await Promise.all([
        listQueuedOrders(),
        listQueuedCollects(),
        listQueuedTillActions(),
      ])
      if (!cancelled) {
        setPending(orders)
        setPendingCollects(collects)
        setPendingTillActions(tillActions)
      }
    }

    function scheduleNext() {
      if (timer) clearTimeout(timer)
      timer = setTimeout(runSync, backoffDelayMs(consecutiveFailures))
    }

    async function runSync() {
      if (running || cancelled) return
      running = true
      try {
        const orderResult = await sendQueuedOrders()
        const collectResult = await sendQueuedCollects()
        const tillActionResult = await sendQueuedTillActions()
        const networkDown =
          (!orderResult.skipped && orderResult.networkDown) || collectResult.networkDown || tillActionResult.networkDown
        if (!orderResult.skipped) {
          consecutiveFailures = networkDown ? consecutiveFailures + 1 : 0
          if (!cancelled) setOffline(networkDown)
        }
        await refreshPending()
      } finally {
        running = false
        if (!cancelled) scheduleNext()
      }
    }
    runSyncRef.current = () => {
      runSync()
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

  return { pending, pendingCollects, pendingTillActions, offline, refresh: () => runSyncRef.current() }
}
