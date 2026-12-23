'use client'

import type { OfflineSyncStatus } from '../../lib/offline/useOfflineSync'
import { badgeClass } from '../ui/styles'

/**
 * The one simple status every staff screen shows for the offline order queue (spec Part B10).
 * Takes the status rather than calling useOfflineSync() itself, so a screen that also needs
 * the queue for its own UI (the waiter's "Not sent yet" list, B6) runs the sync loop once, not
 * once per component.
 */
export function OfflineStatus({ status, className = '' }: { status: OfflineSyncStatus; className?: string }) {
  const { pending, pendingCollects, pendingTillActions, offline } = status
  // One combined count: a new order, a pickup, and a pay/hand-over (B8) are all just "something
  // not sent yet" from this device's point of view — the queue each belongs to only matters to
  // the code resending it.
  const waiting = pending.length + pendingCollects.length + pendingTillActions.length

  if (waiting === 0) {
    return <p role="status" className={`${badgeClass('success')} ${className}`}>All saved</p>
  }
  if (offline) {
    return <p role="status" className={`${badgeClass('warning')} ${className}`}>No internet — saved on this device, will send automatically</p>
  }
  return (
    <p role="status" className={`${badgeClass('info')} ${className}`}>
      {waiting} {waiting === 1 ? 'thing' : 'things'} waiting to send
    </p>
  )
}
