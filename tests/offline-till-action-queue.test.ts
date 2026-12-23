import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  listQueuedTillActions,
  removeQueuedTillAction,
  saveQueuedTillAction,
  type QueuedTillAction,
} from '../src/lib/offline/tillActionQueue'

function tillAction(overrides: Partial<QueuedTillAction> = {}): QueuedTillAction {
  return {
    orderId: crypto.randomUUID(),
    slug: 'choco',
    version: 1,
    action: 'pay',
    queuedAt: new Date().toISOString(),
    ...overrides,
  }
}

describe('offline pending-till-action queue (IndexedDB-backed)', () => {
  beforeEach(async () => {
    for (const a of await listQueuedTillActions()) await removeQueuedTillAction(a.orderId, a.action)
  })

  it('saves a queued till action and lists it back', async () => {
    const a = tillAction()
    await saveQueuedTillAction(a)
    const listed = await listQueuedTillActions()
    expect(listed).toHaveLength(1)
    expect(listed[0]).toEqual(a)
  })

  it('removes a queued till action by order id and action, leaving the others', async () => {
    const a = tillAction({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = tillAction({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedTillAction(a)
    await saveQueuedTillAction(b)
    await removeQueuedTillAction(a.orderId, a.action)
    const listed = await listQueuedTillActions()
    expect(listed.map((x) => x.orderId)).toEqual([b.orderId])
  })

  it('lists queued till actions oldest first, regardless of insertion order', async () => {
    const oldest = tillAction({ queuedAt: '2026-12-23T09:00:00.000Z' })
    const middle = tillAction({ queuedAt: '2026-12-23T09:05:00.000Z' })
    const newest = tillAction({ queuedAt: '2026-12-23T09:10:00.000Z' })
    await saveQueuedTillAction(newest)
    await saveQueuedTillAction(oldest)
    await saveQueuedTillAction(middle)
    const listed = await listQueuedTillActions()
    expect(listed.map((x) => x.orderId)).toEqual([oldest.orderId, middle.orderId, newest.orderId])
  })

  it('saving the same order id and action again replaces it, not duplicates it', async () => {
    const a = tillAction()
    await saveQueuedTillAction(a)
    await saveQueuedTillAction({ ...a, version: 2 })
    const listed = await listQueuedTillActions()
    expect(listed).toHaveLength(1)
    expect(listed[0].version).toBe(2)
  })

  it('keeps pay and hand-over queued separately for the same order', async () => {
    const orderId = crypto.randomUUID()
    const pay = tillAction({ orderId, action: 'pay', queuedAt: '2026-12-23T09:00:00.000Z' })
    const handOver = tillAction({ orderId, action: 'hand-over', queuedAt: '2026-12-23T09:00:01.000Z' })
    await saveQueuedTillAction(pay)
    await saveQueuedTillAction(handOver)
    const listed = await listQueuedTillActions()
    expect(listed).toHaveLength(2)
    expect(listed.map((x) => x.action).sort()).toEqual(['hand-over', 'pay'])
  })
})
