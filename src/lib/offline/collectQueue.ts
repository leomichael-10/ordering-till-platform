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
  /** Whoever was actually signed in when this was tapped. Resent on every retry, unchanged:
   *  the server holds the action rather than crediting it to a different person who has since
   *  signed in on the same device (B8 review fix, same idea as orders' takenByUserId, B9). */
  tappedByUserId?: string
  /** Set when the server has definitely rejected this action for a reason that is not simply
   *  "not sent yet" (the order changed, was cancelled, ...). Stays queued and visible rather
   *  than being dropped silently, so staff can see why and the sync loop keeps retrying it. */
  lastError?: string
}

export async function saveQueuedCollect(collect: QueuedCollect): Promise<boolean> {
  if (!hasIndexedDb()) return false
  try {
    await withStore(STORES.pendingCollects, 'readwrite', (store) => store.put(collect))
    return true
  } catch {
    return false
  }
}

export async function removeQueuedCollect(orderId: string): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingCollects, 'readwrite', (store) => store.delete(orderId))
}

export async function markQueuedCollectFailed(orderId: string, error: string): Promise<void> {
  if (!hasIndexedDb()) return
  const existing = await withStore<QueuedCollect | undefined>(STORES.pendingCollects, 'readonly', (store) =>
    store.get(orderId)
  )
  if (!existing) return
  await withStore(STORES.pendingCollects, 'readwrite', (store) => store.put({ ...existing, lastError: error }))
}

/** Takes the order's current version after someone else (the cashier paying) raised it (fix 4). */
export async function updateQueuedCollectVersion(orderId: string, version: number): Promise<void> {
  if (!hasIndexedDb()) return
  const existing = await withStore<QueuedCollect | undefined>(STORES.pendingCollects, 'readonly', (store) =>
    store.get(orderId)
  )
  if (!existing) return
  await withStore(STORES.pendingCollects, 'readwrite', (store) => store.put({ ...existing, version, lastError: undefined }))
}

export async function listQueuedCollects(): Promise<QueuedCollect[]> {
  if (!hasIndexedDb()) return []
  const collects = await withStore<QueuedCollect[]>(STORES.pendingCollects, 'readonly', (store) => store.getAll())
  return [...collects].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
}
