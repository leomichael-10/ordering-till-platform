// A cashier paying or handing over an order already on the server (B8) must work even while
// offline, and must survive a reload before it ever reaches the server. This queues that one
// action, keyed by order id AND action — the same order can have both a pay and a hand-over
// queued at once if both were done offline before either synced.

import { hasIndexedDb, STORES, withStore } from './db'

export type QueuedTillAction = {
  orderId: string
  slug: string
  /** The order's version at the time it was queued, for the usual optimistic-concurrency check.
   *  Self-healed (see updateQueuedTillActionVersion) if a sibling action for the same order
   *  reaches the server first and bumps the real version before this one sends. */
  version: number
  action: 'pay' | 'hand-over'
  /** ISO timestamp this action was queued — sync sends oldest first. */
  queuedAt: string
  /** Whoever was actually signed in when this was tapped. Resent on every retry, unchanged:
   *  the server holds the action rather than crediting it to a different person who has since
   *  signed in on the same device (B8 review fix, same idea as orders' takenByUserId, B9). */
  tappedByUserId?: string
  /** For a 'pay' action: the total the cashier actually saw on screen when they tapped Paid.
   *  Checked against the order's live total before ever resending a stale-version pay — if the
   *  amount has changed while this sat queued, it is never auto-charged; the cashier sees it. */
  expectedTotalCents?: number
  /** Set when the server has definitely rejected this action for a reason that is not simply
   *  "not sent yet" (the order changed, the amount changed, ...). Stays queued and visible
   *  rather than being dropped silently, so staff can see why and act. */
  lastError?: string
}

export async function saveQueuedTillAction(action: QueuedTillAction): Promise<boolean> {
  if (!hasIndexedDb()) return false
  try {
    await withStore(STORES.pendingTillActions, 'readwrite', (store) => store.put(action))
    return true
  } catch {
    return false
  }
}

export async function removeQueuedTillAction(orderId: string, action: 'pay' | 'hand-over'): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingTillActions, 'readwrite', (store) => store.delete([orderId, action]))
}

export async function markQueuedTillActionFailed(orderId: string, action: 'pay' | 'hand-over', error: string): Promise<void> {
  if (!hasIndexedDb()) return
  const existing = await withStore<QueuedTillAction | undefined>(STORES.pendingTillActions, 'readonly', (store) =>
    store.get([orderId, action])
  )
  if (!existing) return
  await withStore(STORES.pendingTillActions, 'readwrite', (store) => store.put({ ...existing, lastError: error }))
}

/** Corrects a queued pay action's remembered version once the server has shown a fresher one
 *  (a sibling hand-over for the same order reached the server first and bumped it) — so the
 *  next resend succeeds instead of failing the same stale-version check forever. */
export async function updateQueuedTillActionVersion(orderId: string, action: 'pay' | 'hand-over', version: number): Promise<void> {
  if (!hasIndexedDb()) return
  const existing = await withStore<QueuedTillAction | undefined>(STORES.pendingTillActions, 'readonly', (store) =>
    store.get([orderId, action])
  )
  if (!existing) return
  await withStore(STORES.pendingTillActions, 'readwrite', (store) => store.put({ ...existing, version, lastError: undefined }))
}

export async function listQueuedTillActions(): Promise<QueuedTillAction[]> {
  if (!hasIndexedDb()) return []
  const actions = await withStore<QueuedTillAction[]>(STORES.pendingTillActions, 'readonly', (store) => store.getAll())
  return [...actions].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
}
