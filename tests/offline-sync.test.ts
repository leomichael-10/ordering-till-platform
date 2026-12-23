import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listQueuedOrders, removeQueuedOrder, saveQueuedOrder, type QueuedStaffOrder } from '../src/lib/offline/queue'
import { sendQueuedOrders } from '../src/lib/offline/sync'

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

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('sendQueuedOrders', () => {
  beforeEach(async () => {
    for (const o of await listQueuedOrders()) await removeQueuedOrder(o.idempotencyKey)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends every queued order and removes each from the queue once the server confirms it (201)', async () => {
    const a = order({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = order({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedOrder(a)
    await saveQueuedOrder(b)
    const fetchMock = vi.fn(async () => jsonResponse(201, { id: 'order-1' }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await sendQueuedOrders()

    expect(result).toEqual({ sent: [a.idempotencyKey, b.idempotencyKey], failed: [], networkDown: false })
    expect(await listQueuedOrders()).toHaveLength(0)
  })

  it('resends the original take time, event and shown total (B5), never a freshly generated one', async () => {
    const queuedAt = '2026-12-23T04:00:00.000Z'
    const a = order({ queuedAt, eventId: 'event-1', offlineTotalCents: 750 })
    await saveQueuedOrder(a)
    let sentBody: Record<string, unknown> = {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        sentBody = JSON.parse(init.body)
        return jsonResponse(201, { id: 'x' })
      })
    )

    await sendQueuedOrders()

    expect(sentBody.takenAt).toBe(queuedAt)
    expect(sentBody.eventId).toBe('event-1')
    expect(sentBody.offlineTotalCents).toBe(750)
  })

  it('sends oldest first', async () => {
    const newest = order({ queuedAt: '2026-12-23T10:00:05.000Z' })
    const oldest = order({ queuedAt: '2026-12-23T10:00:00.000Z' })
    await saveQueuedOrder(newest)
    await saveQueuedOrder(oldest)
    const sentOrder: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        sentOrder.push(JSON.parse(init.body).idempotencyKey)
        return jsonResponse(201, { id: 'x' })
      })
    )

    await sendQueuedOrders()

    expect(sentOrder).toEqual([oldest.idempotencyKey, newest.idempotencyKey])
  })

  it('stops the pass and reports networkDown when a request never reaches the server, leaving it and later orders queued', async () => {
    const a = order({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = order({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedOrder(a)
    await saveQueuedOrder(b)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
    )

    const result = await sendQueuedOrders()

    expect(result.networkDown).toBe(true)
    expect(result.sent).toEqual([])
    const stillQueued = await listQueuedOrders()
    expect(stillQueued.map((o) => o.idempotencyKey).sort()).toEqual([a.idempotencyKey, b.idempotencyKey].sort())
  })

  it('removes an order on a 409 idempotency conflict: the server already has a different order under that key', async () => {
    const a = order()
    await saveQueuedOrder(a)
    // The real API includes the existing order in the body for this specific 409 — that is
    // what distinguishes it from a business-rule rejection (which never does).
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(409, { error: 'This idempotency key was already used for a different order', order: { id: 'other' } }))
    )

    const result = await sendQueuedOrders()

    expect(result).toEqual({ sent: [], failed: [a.idempotencyKey], networkDown: false })
    expect(await listQueuedOrders()).toHaveLength(0)
  })

  it('keeps a definitely-rejected order queued with its error, instead of deleting it silently', async () => {
    const a = order()
    await saveQueuedOrder(a)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: 'There is no current event. Ask the owner to start one.' })))

    const result = await sendQueuedOrders()

    expect(result.failed).toEqual([a.idempotencyKey])
    const stillQueued = await listQueuedOrders()
    expect(stillQueued).toHaveLength(1)
    expect(stillQueued[0].lastError).toBe('There is no current event. Ask the owner to start one.')
  })

  it('does not run a second send while one is already in flight on another tab (navigator.locks held elsewhere)', async () => {
    const a = order()
    await saveQueuedOrder(a)
    const fetchMock = vi.fn(async () => jsonResponse(201, { id: 'x' }))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('navigator', {
      locks: {
        request: async (_name: string, _opts: { ifAvailable?: boolean }, callback: (lock: unknown) => unknown) => callback(null),
      },
    })

    const result = await sendQueuedOrders()

    expect(result.skipped).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await listQueuedOrders()).toHaveLength(1)
  })
})
