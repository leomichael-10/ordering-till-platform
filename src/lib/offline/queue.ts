// Every waiter and cashier order is written here before it is ever sent to the server, and
// removed only once the server has confirmed it. Nothing here assumes a browser is present:
// callers outside one (SSR, tests) get safe no-ops instead of a thrown ReferenceError.

import { hasIndexedDb, STORES, withStore } from './db'

export type QueuedStaffOrder = {
  idempotencyKey: string
  slug: string
  lines: {
    menuItemId: string
    qty: number
    isGift: boolean
    /** Denormalized at the moment the order was queued, so an unsent order can still show
     *  its items by name — large, for the waiter to show the counter (B6) — with no menu
     *  fetch and no dependency on the item still existing or being priced the same. */
    nameSnapshot?: string
    unitPriceCents?: number
  }[]
  staffDiscount: boolean
  /** ISO timestamp the order was first queued on this device — sync sends oldest first, and
   *  resends this as `takenAt` so the server still knows when it was actually taken (B5). */
  queuedAt: string
  /** The event the device had loaded when it took this order (B5). */
  eventId?: string
  /** The short code generated on the device itself for an immediately-paid counter order,
   *  printed before the server has ever seen it (B8). Resent on every retry so the order the
   *  server eventually creates keeps the same code already on the paper ticket. */
  requestedCode?: string
  /** This order's ticket was already printed on the device itself, from its own numbers,
   *  before it ever reached the server (B8). Once it does reach the server, sync silently
   *  claims the print job so no till — this one or another — ever prints a second ticket. */
  printedLocally?: boolean
  /** Whoever was actually signed in on this device when the order was taken (B9). Resent on
   *  every retry, unchanged: the server holds the order rather than sending it under a
   *  different person's name if someone else has since signed in on the same device. */
  takenByUserId?: string
  /** The subtotal shown to staff before this order ever reached the server (B5's drift flag). */
  offlineTotalCents?: number
  /** Set when the server has definitely rejected this order (not a connectivity problem). It
   *  stays queued and visible rather than being dropped silently; staff can see why and act. */
  lastError?: string
  /** The waiter showed their phone to the counter and marked this order picked up before it
   *  ever reached the server (B6). Once this order does reach the server, sync queues the
   *  matching collect action so the pickup is never lost. */
  pickedUpOffline?: boolean
}

/**
 * Returns whether the order is actually durably saved on this device. The caller must never
 * tell staff an order is "saved, will send automatically" when this returns false — IndexedDB
 * may be missing entirely (an old browser, a locked-down private-browsing mode) or the write
 * itself may fail (storage quota) (B8 review point 7).
 */
export async function saveQueuedOrder(order: QueuedStaffOrder): Promise<boolean> {
  if (!hasIndexedDb()) return false
  try {
    await withStore(STORES.pendingOrders, 'readwrite', (store) => store.put(order))
    return true
  } catch {
    return false
  }
}

export async function removeQueuedOrder(idempotencyKey: string): Promise<void> {
  if (!hasIndexedDb()) return
  await withStore(STORES.pendingOrders, 'readwrite', (store) => store.delete(idempotencyKey))
}

export async function markQueuedOrderFailed(idempotencyKey: string, error: string): Promise<void> {
  if (!hasIndexedDb()) return
  const existing = await withStore<QueuedStaffOrder | undefined>(STORES.pendingOrders, 'readonly', (store) =>
    store.get(idempotencyKey)
  )
  if (!existing) return
  await withStore(STORES.pendingOrders, 'readwrite', (store) => store.put({ ...existing, lastError: error }))
}

export async function markQueuedOrderPickedUp(idempotencyKey: string): Promise<void> {
  if (!hasIndexedDb()) return
  const existing = await withStore<QueuedStaffOrder | undefined>(STORES.pendingOrders, 'readonly', (store) =>
    store.get(idempotencyKey)
  )
  if (!existing) return
  await withStore(STORES.pendingOrders, 'readwrite', (store) => store.put({ ...existing, pickedUpOffline: true }))
}

export async function listQueuedOrders(): Promise<QueuedStaffOrder[]> {
  if (!hasIndexedDb()) return []
  const orders = await withStore<QueuedStaffOrder[]>(STORES.pendingOrders, 'readonly', (store) => store.getAll())
  return [...orders].sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))
}

/** Asks the browser not to evict this device's queued orders under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  const storage = (globalThis as { navigator?: { storage?: StorageManager } }).navigator?.storage
  if (!storage?.persist) return false
  try {
    return await storage.persist()
  } catch {
    return false
  }
}
