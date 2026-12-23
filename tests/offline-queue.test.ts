import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listQueuedOrders,
  markQueuedOrderFailed,
  markQueuedOrderPickedUp,
  removeQueuedOrder,
  requestPersistentStorage,
  saveQueuedOrder,
  type QueuedStaffOrder,
} from '../src/lib/offline/queue'

function order(overrides: Partial<QueuedStaffOrder> = {}): QueuedStaffOrder {
  return {
    idempotencyKey: crypto.randomUUID(),
    slug: 'choco',
    lines: [{ menuItemId: 'item-1', qty: 2, isGift: false }],
    staffDiscount: false,
    queuedAt: new Date().toISOString(),
    ...overrides,
  }
}

describe('offline order queue (IndexedDB-backed)', () => {
  beforeEach(async () => {
    for (const o of await listQueuedOrders()) await removeQueuedOrder(o.idempotencyKey)
  })

  it('saves a queued order and lists it back', async () => {
    const o = order()
    await saveQueuedOrder(o)
    const listed = await listQueuedOrders()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toEqual(o)
  })

  it('removes a queued order by idempotency key, leaving the others', async () => {
    const a = order({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = order({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedOrder(a)
    await saveQueuedOrder(b)
    await removeQueuedOrder(a.idempotencyKey)
    const listed = await listQueuedOrders()
    expect(listed.map((o) => o.idempotencyKey)).toEqual([b.idempotencyKey])
  })

  it('lists queued orders oldest first, regardless of insertion order', async () => {
    const oldest = order({ queuedAt: '2026-12-23T09:00:00.000Z' })
    const middle = order({ queuedAt: '2026-12-23T09:05:00.000Z' })
    const newest = order({ queuedAt: '2026-12-23T09:10:00.000Z' })
    await saveQueuedOrder(newest)
    await saveQueuedOrder(oldest)
    await saveQueuedOrder(middle)
    const listed = await listQueuedOrders()
    expect(listed.map((o) => o.idempotencyKey)).toEqual([
      oldest.idempotencyKey,
      middle.idempotencyKey,
      newest.idempotencyKey,
    ])
  })

  it('saving an order with the same idempotency key again replaces it, not duplicates it', async () => {
    const o = order()
    await saveQueuedOrder(o)
    await saveQueuedOrder({ ...o, staffDiscount: true })
    const listed = await listQueuedOrders()
    expect(listed).toHaveLength(1)
    expect(listed[0].staffDiscount).toBe(true)
  })

  it('marks a queued order as failed with a reason, without removing it from the queue', async () => {
    const o = order()
    await saveQueuedOrder(o)
    await markQueuedOrderFailed(o.idempotencyKey, 'There is no current event.')
    const listed = await listQueuedOrders()
    expect(listed).toHaveLength(1)
    expect(listed[0].lastError).toBe('There is no current event.')
  })

  it('marking a nonexistent order as failed does nothing (never invents a queued order)', async () => {
    await markQueuedOrderFailed('does-not-exist', 'whatever')
    expect(await listQueuedOrders()).toHaveLength(0)
  })

  it('marks a queued (unsent) order picked up offline, without removing it from the queue (B6)', async () => {
    const o = order()
    await saveQueuedOrder(o)
    await markQueuedOrderPickedUp(o.idempotencyKey)
    const listed = await listQueuedOrders()
    expect(listed).toHaveLength(1)
    expect(listed[0].pickedUpOffline).toBe(true)
  })

  it('marking a nonexistent queued order picked up does nothing (never invents a queued order)', async () => {
    await markQueuedOrderPickedUp('does-not-exist')
    expect(await listQueuedOrders()).toHaveLength(0)
  })
})

describe('requestPersistentStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks the browser to persist storage and reports whether it was granted', async () => {
    vi.stubGlobal('navigator', { storage: { persist: async () => true } })
    await expect(requestPersistentStorage()).resolves.toBe(true)
  })

  it('resolves false without throwing when the browser has no storage.persist()', async () => {
    vi.stubGlobal('navigator', {})
    await expect(requestPersistentStorage()).resolves.toBe(false)
  })
})

describe('saveQueuedOrder reports whether the order is actually saved (B8 review point 7)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves true once the order is actually written', async () => {
    await expect(saveQueuedOrder(order())).resolves.toBe(true)
  })

  it('resolves false, without throwing, when this browser has no IndexedDB at all', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(saveQueuedOrder(order())).resolves.toBe(false)
  })
})
