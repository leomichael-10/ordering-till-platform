import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listQueuedCollects,
  markQueuedCollectFailed, updateQueuedCollectVersion,
  removeQueuedCollect,
  saveQueuedCollect,
  type QueuedCollect,
} from '../src/lib/offline/collectQueue'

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

  it('keeps who tapped it, for the server to check against whoever is signed in when it finally sends', async () => {
    const c = collect({ tappedByUserId: 'user-ali' })
    await saveQueuedCollect(c)
    const listed = await listQueuedCollects()
    expect(listed[0].tappedByUserId).toBe('user-ali')
  })

  it('marks a queued collect action failed with a visible reason, without removing it', async () => {
    const c = collect()
    await saveQueuedCollect(c)
    await markQueuedCollectFailed(c.orderId, 'This order changed')
    const listed = await listQueuedCollects()
    expect(listed).toHaveLength(1)
    expect(listed[0].lastError).toBe('This order changed')
  })

  it('takes a new version and clears its error (fix 4)', async () => {
    const c = collect({ version: 0 })
    await saveQueuedCollect(c)
    await markQueuedCollectFailed(c.orderId, 'old')
    await updateQueuedCollectVersion(c.orderId, 3)
    const [listed] = await listQueuedCollects()
    expect(listed.version).toBe(3)
    expect(listed.lastError).toBeUndefined()
  })

  it('marking a nonexistent queued collect action failed does nothing', async () => {
    await markQueuedCollectFailed('does-not-exist', 'whatever')
    expect(await listQueuedCollects()).toHaveLength(0)
  })
})

describe('saveQueuedCollect reports whether it is actually saved (B8 review point 7)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves true once the action is actually written', async () => {
    await expect(saveQueuedCollect(collect())).resolves.toBe(true)
  })

  it('resolves false, without throwing, when this browser has no IndexedDB at all', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(saveQueuedCollect(collect())).resolves.toBe(false)
  })
})
