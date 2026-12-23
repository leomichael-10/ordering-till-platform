// A waiter marking their own order picked up (B6) must work even while offline, and must
// survive a reload before it ever reaches the server. This queues that one action — keyed by
// the server order id, since by the time a collect action is queued the order already has one
// (either it was already a synced order, or the matching order just synced and queue.ts's
// markQueuedOrderPickedUp handled the still-unsent case).

import { hasIndexedDb, STORES, withStore } from './db'

export type QueuedCollect = {
  orderId: string
  slug: string
  /** The order's version at the time it was queued, for the usual optimistic-concurrency check. */
  version: number
  /** ISO timestamp this action was queued — sync sends oldest first. */
  queuedAt: string
}

export async function saveQueuedCollect(collect: QueuedCollect): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingCollects, 'readwrite', (store) => store.put(collect))
}

export async function removeQueuedCollect(orderId: string): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingCollects, 'readwrite', (store) => store.delete(orderId))
}

export async function listQueuedCollects(): Promise<QueuedCollect[]> {
  if (!hasIndexedDb()) return []
  const collects = await withStore<QueuedCollect[]>(STORES.pendingCollects, 'readonly', (store) => store.getAll())
  return [...collects].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
}
