// Drains the offline order queue (src/lib/offline/queue.ts) to the server. Sends oldest
// first; stops the whole pass the moment a request cannot even reach the server (so a
// backoff-paced caller doesn't hammer a dead connection order by order); a request that DOES
// reach the server but is rejected is handled per the real response, never by guessing.

import { listQueuedOrders, markQueuedOrderFailed, removeQueuedOrder } from './queue'
import { listQueuedCollects, markQueuedCollectFailed, removeQueuedCollect, saveQueuedCollect, updateQueuedCollectVersion } from './collectQueue'
import {
  listQueuedTillActions,
  markQueuedTillActionFailed,
  removeQueuedTillAction,
  updateQueuedTillActionVersion,
} from './tillActionQueue'

// Weak internet (a real request, just a very slow one) must not hang a sync pass forever, and
// must never be read as a rejection: AbortSignal.timeout() makes fetch() reject the same way a
// dropped connection does, which every send loop below already treats as "network down, keep
// everything queued, try again later" (B8 review point 6).
const SEND_TIMEOUT_MS = 8000

function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) })
}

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
      response = await fetchWithTimeout('/api/staff/orders', {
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
          // The device's own code, already on a ticket it may have printed itself (B8) — kept
          // across every retry so the order the server creates matches that paper ticket.
          ...(order.requestedCode ? { requestedCode: order.requestedCode } : {}),
          // Whoever actually took it (B9) — kept unchanged across every retry, so the server
          // can refuse to send it under someone else's name if this device is signed in as a
          // different person by the time the connection comes back.
          ...(order.takenByUserId ? { takenByUserId: order.takenByUserId } : {}),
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
      if (order.pickedUpOffline || order.printedLocally) {
        const created: { id?: unknown; version?: unknown } = await response.json().catch(() => ({}))
        if (typeof created.id === 'string') {
          if (order.pickedUpOffline && typeof created.version === 'number') {
            // The waiter already showed their phone to the counter and marked this picked up
            // before it ever reached the server (B6) — now that it has a real order id, queue
            // the matching collect action so that pickup is never lost.
            await saveQueuedCollect({
              orderId: created.id,
              slug: order.slug,
              version: created.version,
              queuedAt: new Date().toISOString(),
              ...(order.takenByUserId ? { tappedByUserId: order.takenByUserId } : {}),
            })
          }
          if (order.printedLocally) {
            // Already printed on the device itself, from its own numbers (B8) — silently
            // claim the print job so no till ever prints a second ticket for it. A failure
            // here is not retried: the order itself has already synced successfully, and the
            // worst case is a rare duplicate ticket from the normal auto-print queue.
            try {
              await fetchWithTimeout(`/api/till/orders/${created.id}/printed`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ slug: order.slug }),
              })
            } catch {
              // See above: not retried.
            }
          }
        }
      }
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

export type CollectSyncOutcome = { sent: string[]; failed: string[]; networkDown: boolean }

/**
 * Drains the pending-collect queue (B6): a waiter marking their own order picked up, resent
 * until the server confirms it. Same shape as sendQueuedOrders, minus the cross-tab lock — a
 * duplicate collect attempt is harmless (the version check just turns it into a 409 the server
 * has already answered), so there is nothing to coordinate between tabs here.
 *
 * Removed ONLY on success, or once the fresh order the server sends back shows the pickup is
 * already recorded — never on a rejection that means something real is still unresolved (the
 * wrong person is now signed in, the order was cancelled, a timeout, ...). Those stay queued
 * and visible (B8 review points 1 and 2: a cashier's pickup must never silently disappear).
 */
export async function sendQueuedCollects(): Promise<CollectSyncOutcome> {
  const pending = await listQueuedCollects()
  const sent: string[] = []
  const failed: string[] = []

  for (const collect of pending) {
    let response: Response
    try {
      response = await fetchWithTimeout(`/api/staff/orders/${collect.orderId}/collect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: collect.slug,
          version: collect.version,
          ...(collect.tappedByUserId ? { tappedByUserId: collect.tappedByUserId } : {}),
        }),
      })
    } catch {
      return { sent, failed, networkDown: true }
    }

    if (response.ok) {
      await removeQueuedCollect(collect.orderId)
      sent.push(collect.orderId)
      continue
    }

    const body: { error?: string; order?: { collectedAt?: string | null; status?: string; version?: number } } | null =
      await response.json().catch(() => null)
    if (body?.order?.collectedAt) {
      // Already picked up — the goal state is already true, nothing lost (B8's "count it once").
      await removeQueuedCollect(collect.orderId)
      sent.push(collect.orderId)
      continue
    }
    // The cashier paid it first and raised the version: still a pickup to record, so take the new
    // version and send it again on the next pass (fix 4), as a queued pay does.
    const order = body?.order
    if (
      response.status === 409 && order && (order.status === 'PLACED' || order.status === 'PAID') &&
      typeof order.version === 'number' && order.version !== collect.version
    ) {
      await updateQueuedCollectVersion(collect.orderId, order.version)
      failed.push(collect.orderId)
      continue
    }

    // A real, unresolved conflict (the order changed, was cancelled, the wrong person is now
    // signed in, a server error, a timeout): stays queued, visibly, with the reason.
    await markQueuedCollectFailed(collect.orderId, body?.error ?? `Server error (${response.status})`)
    failed.push(collect.orderId)
  }

  return { sent, failed, networkDown: false }
}

export type TillActionSyncOutcome = { sent: string[]; failed: string[]; networkDown: boolean }

/**
 * Drains the pending-till-action queue (B8): a cashier paying or handing over an order already
 * on the server, resent until the server confirms it. Same shape as sendQueuedCollects, and for
 * the same reason skips the cross-tab lock — a duplicate pay or hand-over attempt is harmless
 * (the version/collectedAt check just turns it into a 409 the server has already answered).
 *
 * Removed ONLY on success, or once the fresh order the server sends back shows the action's
 * goal is already true — never on a rejection that means something real is still unresolved
 * (B8 review points 1 and 2: a cashier's offline payment or hand-over must never silently
 * disappear). A pay stuck behind a stale version — because a sibling hand-over for the same
 * order reached the server first and bumped it — self-heals to the order's real current
 * version instead of being lost, UNLESS the amount itself has changed, which is never
 * auto-retried: that goes to the cashier to look at (point 3).
 */
export async function sendQueuedTillActions(): Promise<TillActionSyncOutcome> {
  const pending = await listQueuedTillActions()
  const sent: string[] = []
  const failed: string[] = []

  for (const action of pending) {
    let response: Response
    try {
      response = await fetchWithTimeout(`/api/till/orders/${action.orderId}/${action.action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: action.slug,
          version: action.version,
          ...(action.tappedByUserId ? { tappedByUserId: action.tappedByUserId } : {}),
          ...(action.action === 'pay' && action.expectedTotalCents !== undefined ? { expectedTotalCents: action.expectedTotalCents } : {}),
        }),
      })
    } catch {
      return { sent, failed, networkDown: true }
    }

    if (response.ok) {
      await removeQueuedTillAction(action.orderId, action.action)
      sent.push(action.orderId)
      continue
    }

    const body: { error?: string; order?: { status?: string; collectedAt?: string | null; totalCents?: number; version?: number } } | null =
      await response.json().catch(() => null)
    const order = body?.order

    if (!order) {
      await markQueuedTillActionFailed(action.orderId, action.action, body?.error ?? `Server error (${response.status})`)
      failed.push(action.orderId)
      continue
    }

    const alreadyDone = action.action === 'pay' ? order.status === 'PAID' : Boolean(order.collectedAt)
    if (alreadyDone) {
      // The goal state is already true — nothing lost, remove it (B8's "count it once").
      await removeQueuedTillAction(action.orderId, action.action)
      sent.push(action.orderId)
      continue
    }

    const stillPayable = order.status === 'PLACED' || order.status === 'CLAIMED'
    if (action.action === 'pay' && stillPayable && typeof order.version === 'number') {
      const amountChanged = action.expectedTotalCents !== undefined && order.totalCents !== action.expectedTotalCents
      if (amountChanged) {
        await markQueuedTillActionFailed(
          action.orderId,
          action.action,
          'The total changed while this was offline — check the amount before charging again.'
        )
        failed.push(action.orderId)
        continue
      }
      // A stale version left by a sibling action for the same order (e.g. a hand-over queued
      // alongside this pay) that reached the server first — self-heal rather than lose the
      // payment. The next pass resends with the order's real current version.
      await updateQueuedTillActionVersion(action.orderId, action.action, order.version)
      failed.push(action.orderId)
      continue
    }

    // Any other rejection (cancelled, a hand-over on an order not yet paid, a server error, a
    // timeout): a genuine, visible conflict. Stays queued, never dropped silently.
    await markQueuedTillActionFailed(action.orderId, action.action, body?.error ?? `Server error (${response.status})`)
    failed.push(action.orderId)
  }

  return { sent, failed, networkDown: false }
}
