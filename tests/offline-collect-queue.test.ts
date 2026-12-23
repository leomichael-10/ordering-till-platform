import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { listQueuedCollects, removeQueuedCollect, saveQueuedCollect, type QueuedCollect } from '../src/lib/offline/collectQueue'

function collect(overrides: Partial<QueuedCollect> = {}): QueuedCollect {
  return {
    orderId: crypto.randomUUID(),
    slug: 'choco',
    version: 1,
    queuedAt: new Date().toISOString(),
    ...overrides,
  }
}

describe('offline pending-collect queue (IndexedDB-backed)', () => {
  beforeEach(async () => {
    for (const c of await listQueuedCollects()) await removeQueuedCollect(c.orderId)
  })

  it('saves a queued collect action and lists it back', async () => {
    const c = collect()
    await saveQueuedCollect(c)
    const listed = await listQueuedCollects()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toEqual(c)
  })

  it('removes a queued collect action by order id, leaving the others', async () => {
    const a = collect({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = collect({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedCollect(a)
    await saveQueuedCollect(b)
    await removeQueuedCollect(a.orderId)
    const listed = await listQueuedCollects()
    expect(listed.map((c) => c.orderId)).toEqual([b.orderId])
  })

  it('lists queued collect actions oldest first, regardless of insertion order', async () => {
    const oldest = collect({ queuedAt: '2026-12-23T09:00:00.000Z' })
    const middle = collect({ queuedAt: '2026-12-23T09:05:00.000Z' })
    const newest = collect({ queuedAt: '2026-12-23T09:10:00.000Z' })
    await saveQueuedCollect(newest)
    await saveQueuedCollect(oldest)
    await saveQueuedCollect(middle)
    const listed = await listQueuedCollects()
    expect(listed.map((c) => c.orderId)).toEqual([oldest.orderId, middle.orderId, newest.orderId])
  })

  it('saving a collect action with the same order id again replaces it, not duplicates it', async () => {
    const c = collect()
    await saveQueuedCollect(c)
    await saveQueuedCollect({ ...c, version: 2 })
    const listed = await listQueuedCollects()
    expect(listed).toHaveLength(1)
    expect(listed[0].version).toBe(2)
  })
})
