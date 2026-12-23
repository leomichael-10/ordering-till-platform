import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listQueuedTillActions,
  markQueuedTillActionFailed,
  removeQueuedTillAction,
  saveQueuedTillAction,
  updateQueuedTillActionVersion,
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

  it('keeps who tapped it, for the server to check against whoever is signed in when it finally sends', async () => {
    const a = tillAction({ tappedByUserId: 'user-ali' })
    await saveQueuedTillAction(a)
    const listed = await listQueuedTillActions()
    expect(listed[0].tappedByUserId).toBe('user-ali')
  })

  it('keeps the total the cashier saw when they tapped Pay, so a resend never charges a changed amount silently', async () => {
    const a = tillAction({ action: 'pay', expectedTotalCents: 4500 })
    await saveQueuedTillAction(a)
    const listed = await listQueuedTillActions()
    expect(listed[0].expectedTotalCents).toBe(4500)
  })

  it('marks a queued till action failed with a visible reason, without removing it', async () => {
    const a = tillAction()
    await saveQueuedTillAction(a)
    await markQueuedTillActionFailed(a.orderId, a.action, 'The total changed while offline — check before charging')
    const listed = await listQueuedTillActions()
    expect(listed).toHaveLength(1)
    expect(listed[0].lastError).toBe('The total changed while offline — check before charging')
  })

  it('marking a nonexistent queued till action failed does nothing', async () => {
    await markQueuedTillActionFailed('does-not-exist', 'pay', 'whatever')
    expect(await listQueuedTillActions()).toHaveLength(0)
  })

  it('updates a queued pay action to the order\'s current version, so a stale version left by an interleaved hand-over self-heals', async () => {
    const a = tillAction({ action: 'pay', version: 1 })
    await saveQueuedTillAction(a)
    await updateQueuedTillActionVersion(a.orderId, a.action, 5)
    const listed = await listQueuedTillActions()
    expect(listed[0].version).toBe(5)
  })
})

describe('saveQueuedTillAction reports whether it is actually saved (B8 review point 7)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('resolves true once the action is actually written', async () => {
    await expect(saveQueuedTillAction(tillAction())).resolves.toBe(true)
  })

  it('resolves false, without throwing, when this browser has no IndexedDB at all', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(saveQueuedTillAction(tillAction())).resolves.toBe(false)
  })
})
