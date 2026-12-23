'use client'

import { clearCachedPages } from '../../lib/offline/serviceWorker'
import { listQueuedOrders } from '../../lib/offline/queue'
import { listQueuedCollects } from '../../lib/offline/collectQueue'
import { listQueuedTillActions } from '../../lib/offline/tillActionQueue'

export function SignOutButton({ slug, className }: { slug: string; className?: string }) {
  async function signOut() {
    // Unsent work needs THIS person signed in to ever reach the server (B9) — warn before
    // signing out rather than silently stranding it, but still let them choose to anyway
    // (handing the phone to someone else, or leaving for the day with no connection back).
    const [orders, collects, tillActions] = await Promise.all([
      listQueuedOrders(),
      listQueuedCollects(),
      listQueuedTillActions(),
    ])
    const waiting = orders.length + collects.length + tillActions.length
    if (waiting > 0) {
      const plural = waiting === 1 ? 'thing' : 'things'
      const ok = window.confirm(
        `${waiting} ${plural} on this device ${waiting === 1 ? 'has' : 'have'} not been sent yet. ` +
          `They will not send until you sign back in. Sign out anyway?`
      )
      if (!ok) return
    }
    try {
      await fetch('/api/session', { method: 'DELETE' })
      // Cached pages only — never the order queue, which must survive sign-out untouched.
      await clearCachedPages()
    } finally {
      window.location.href = `/${slug}/staff`
    }
  }

  return (
    <button type="button" onClick={signOut} className={className}>
      Sign out
    </button>
  )
}
