'use client'

import { useOfflineSync } from '../../lib/offline/useOfflineSync'

/** The one simple status every staff screen shows for the offline order queue (spec Part B10). */
export function OfflineStatus({ className = 'text-xs text-white/40' }: { className?: string }) {
  const { pending, offline } = useOfflineSync()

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
