// Drains the offline order queue (src/lib/offline/queue.ts) to the server. Sends oldest
// first; stops the whole pass the moment a request cannot even reach the server (so a
// backoff-paced caller doesn't hammer a dead connection order by order); a request that DOES
// reach the server but is rejected is handled per the real response, never by guessing.

import { listQueuedOrders, markQueuedOrderFailed, removeQueuedOrder } from './queue'

export type SyncOutcome = {
  sent: string[]
  failed: string[]
  networkDown: boolean
  /** Another tab already holds the send lock; this pass did nothing and will be retried later. */
  skipped?: boolean
}

type LockManagerLike = {
  request: <T>(name: string, options: { ifAvailable: boolean }, callback: (lock: unknown) => T | Promise<T>) => Promise<T>
}

export async function sendQueuedOrders(): Promise<SyncOutcome> {
  const locks = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator?.locks
  if (!locks) return runSendLoop()

  // ifAvailable: if another tab already holds this lock, don't queue up behind it — skip this
  // pass entirely. The next scheduled attempt (this tab or that one) will pick up what's left.
  return locks.request('casheir-order-sync', { ifAvailable: true }, async (lock) => {
    if (!lock) return { sent: [], failed: [], networkDown: false, skipped: true }
    return runSendLoop()
  })
}

async function runSendLoop(): Promise<SyncOutcome> {
  const pending = await listQueuedOrders()
  const sent: string[] = []
  const failed: string[] = []

  for (const order of pending) {
    let response: Response
    try {
      response = await fetch('/api/staff/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: order.slug,
          idempotencyKey: order.idempotencyKey,
          lines: order.lines,
          staffDiscount: order.staffDiscount,
          // The original take time (never regenerated on a retry), event and shown total, so
          // a resend still gets B5's "never refused, flagged if drifted" treatment.
          takenAt: order.queuedAt,
          ...(order.eventId ? { eventId: order.eventId } : {}),
          ...(order.offlineTotalCents !== undefined ? { offlineTotalCents: order.offlineTotalCents } : {}),
        }),
      })
    } catch {
      // The connection is down: later orders would fail too. Stop and let the backoff-paced
      // caller try the whole queue again later.
      return { sent, failed, networkDown: true }
    }

    if (response.ok) {
      await removeQueuedOrder(order.idempotencyKey)
      sent.push(order.idempotencyKey)
      continue
    }

    const body: { error?: string; order?: unknown } | null = await response.json().catch(() => null)
    if (response.status === 409 && body?.order) {
      // The idempotency key already names a different, real order on the server (B4). The
      // server has already spoken; nothing more sending can do for this queued copy.
      await removeQueuedOrder(order.idempotencyKey)
      failed.push(order.idempotencyKey)
      continue
    }

    // Any other rejection (no current event, a dropped item, a malformed request, a server
    // error): stays queued, visibly, with the reason. Never dropped silently.
    await markQueuedOrderFailed(order.idempotencyKey, body?.error ?? `Server error (${response.status})`)
    failed.push(order.idempotencyKey)
  }

  return { sent, failed, networkDown: false }
}
