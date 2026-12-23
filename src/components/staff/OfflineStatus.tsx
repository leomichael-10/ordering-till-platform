'use client'

import type { OfflineSyncStatus } from '../../lib/offline/useOfflineSync'

/**
 * The one simple status every staff screen shows for the offline order queue (spec Part B10).
 * Takes the status rather than calling useOfflineSync() itself, so a screen that also needs
 * the queue for its own UI (the waiter's "Not sent yet" list, B6) runs the sync loop once, not
 * once per component.
 */
export function OfflineStatus({ status, className = 'text-xs text-white/40' }: { status: OfflineSyncStatus; className?: string }) {
  const { pending, offline } = status

  if (pending.length === 0) {
    return <p className={className}>All saved</p>
  }
  if (offline) {
    return <p className={className}>No internet, orders are saved on this phone</p>
  }
  return (
    <p className={className}>
      {pending.length} {pending.length === 1 ? 'order' : 'orders'} waiting to send
    </p>
  )
}
