// A cashier paying or handing over an order already on the server (B8) must work even while
// offline, and must survive a reload before it ever reaches the server. This queues that one
// action, keyed by order id AND action — the same order can have both a pay and a hand-over
// queued at once if both were done offline before either synced.

import { hasIndexedDb, STORES, withStore } from './db'

export type QueuedTillAction = {
  orderId: string
  slug: string
  /** The order's version at the time it was queued, for the usual optimistic-concurrency check. */
  version: number
  action: 'pay' | 'hand-over'
  /** ISO timestamp this action was queued — sync sends oldest first. */
  queuedAt: string
}

export async function saveQueuedTillAction(action: QueuedTillAction): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingTillActions, 'readwrite', (store) => store.put(action))
}

export async function removeQueuedTillAction(orderId: string, action: 'pay' | 'hand-over'): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingTillActions, 'readwrite', (store) => store.delete([orderId, action]))
}

export async function listQueuedTillActions(): Promise<QueuedTillAction[]> {
  if (!hasIndexedDb()) return []
  const actions = await withStore<QueuedTillAction[]>(STORES.pendingTillActions, 'readonly', (store) => store.getAll())
  return [...actions].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
}
