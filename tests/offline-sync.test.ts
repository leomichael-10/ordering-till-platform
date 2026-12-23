import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listQueuedOrders, markQueuedOrderPickedUp, removeQueuedOrder, saveQueuedOrder, type QueuedStaffOrder } from '../src/lib/offline/queue'
import { listQueuedCollects, removeQueuedCollect, saveQueuedCollect, type QueuedCollect } from '../src/lib/offline/collectQueue'
import {
  listQueuedTillActions,
  removeQueuedTillAction,
  saveQueuedTillAction,
  type QueuedTillAction,
} from '../src/lib/offline/tillActionQueue'
import { sendQueuedCollects, sendQueuedOrders, sendQueuedTillActions } from '../src/lib/offline/sync'

function collect(overrides: Partial<QueuedCollect> = {}): QueuedCollect {
  return {
    orderId: crypto.randomUUID(),
    slug: 'choco',
    version: 1,
    queuedAt: new Date().toISOString(),
    ...overrides,
  }
}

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
    for (const c of await listQueuedCollects()) await removeQueuedCollect(c.orderId)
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

  it("resends the device's own requested code (B8), never a freshly generated one", async () => {
    const a = order({ requestedCode: 'CH-Q1Q1' })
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

    expect(sentBody.requestedCode).toBe('CH-Q1Q1')
  })

  it('resends who actually took the order (B9), unchanged, so the server can refuse it under a different name', async () => {
    const a = order({ takenByUserId: 'user-sara' })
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

    expect(sentBody.takenByUserId).toBe('user-sara')
  })

  it('silently claims the print job once a queued order already printed locally sends successfully (B8), without touching the collect queue', async () => {
    const a = order({ printedLocally: true })
    await saveQueuedOrder(a)
    const fetchMock = vi.fn(async (url: string) =>
      url === '/api/staff/orders' ? jsonResponse(201, { id: 'order-456', version: 1 }) : jsonResponse(200, { print: false })
    )
    vi.stubGlobal('fetch', fetchMock)

    await sendQueuedOrders()

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/till/orders/order-456/printed',
      expect.objectContaining({ method: 'POST' })
    )
    expect(await listQueuedCollects()).toHaveLength(0)
  })

  it('queues the matching collect action once a queued order marked picked up offline sends successfully (B6)', async () => {
    const a = order()
    await saveQueuedOrder(a)
    await markQueuedOrderPickedUp(a.idempotencyKey)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(201, { id: 'order-123', version: 1 })))

    await sendQueuedOrders()

    const queuedCollects = await listQueuedCollects()
    expect(queuedCollects).toHaveLength(1)
    expect(queuedCollects[0]).toMatchObject({ orderId: 'order-123', slug: 'choco', version: 1 })
  })

  it('never queues a collect action for an order that was not marked picked up offline', async () => {
    const a = order()
    await saveQueuedOrder(a)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(201, { id: 'order-123', version: 1 })))

    await sendQueuedOrders()

    expect(await listQueuedCollects()).toHaveLength(0)
  })
})

describe('sendQueuedCollects', () => {
  beforeEach(async () => {
    for (const c of await listQueuedCollects()) await removeQueuedCollect(c.orderId)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends every queued collect action and removes each once the server confirms it (200)', async () => {
    const a = collect({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = collect({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedCollect(a)
    await saveQueuedCollect(b)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { id: 'x' })))

    const result = await sendQueuedCollects()

    expect(result).toEqual({ sent: [a.orderId, b.orderId], failed: [], networkDown: false })
    expect(await listQueuedCollects()).toHaveLength(0)
  })

  it('sends oldest first', async () => {
    const newest = collect({ queuedAt: '2026-12-23T10:00:05.000Z' })
    const oldest = collect({ queuedAt: '2026-12-23T10:00:00.000Z' })
    await saveQueuedCollect(newest)
    await saveQueuedCollect(oldest)
    const sentOrder: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        sentOrder.push(url.split('/').slice(-2, -1)[0])
        return jsonResponse(200, { id: 'x' })
      })
    )

    await sendQueuedCollects()

    expect(sentOrder).toEqual([oldest.orderId, newest.orderId])
  })

  it('stops the pass and reports networkDown when a request never reaches the server, leaving it and later ones queued', async () => {
    const a = collect({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = collect({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedCollect(a)
    await saveQueuedCollect(b)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
    )

    const result = await sendQueuedCollects()

    expect(result.networkDown).toBe(true)
    expect(result.sent).toEqual([])
    const stillQueued = await listQueuedCollects()
    expect(stillQueued.map((c) => c.orderId).sort()).toEqual([a.orderId, b.orderId].sort())
  })

  it('removes a queued collect action on any definite rejection — nothing more retrying can do', async () => {
    const a = collect()
    await saveQueuedCollect(a)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: 'This order has already been picked up' })))

    const result = await sendQueuedCollects()

    expect(result).toEqual({ sent: [], failed: [a.orderId], networkDown: false })
    expect(await listQueuedCollects()).toHaveLength(0)
  })
})

describe('sendQueuedTillActions', () => {
  beforeEach(async () => {
    for (const a of await listQueuedTillActions()) await removeQueuedTillAction(a.orderId, a.action)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends every queued till action to its own endpoint and removes each once the server confirms it (200)', async () => {
    const pay = tillAction({ action: 'pay', queuedAt: '2026-12-23T10:00:00.000Z' })
    const handOver = tillAction({ action: 'hand-over', queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedTillAction(pay)
    await saveQueuedTillAction(handOver)
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url)
        return jsonResponse(200, { id: 'x' })
      })
    )

    const result = await sendQueuedTillActions()

    expect(result).toEqual({ sent: [pay.orderId, handOver.orderId], failed: [], networkDown: false })
    expect(urls).toEqual([
      `/api/till/orders/${pay.orderId}/pay`,
      `/api/till/orders/${handOver.orderId}/hand-over`,
    ])
    expect(await listQueuedTillActions()).toHaveLength(0)
  })

  it('sends oldest first', async () => {
    const newest = tillAction({ queuedAt: '2026-12-23T10:00:05.000Z' })
    const oldest = tillAction({ queuedAt: '2026-12-23T10:00:00.000Z' })
    await saveQueuedTillAction(newest)
    await saveQueuedTillAction(oldest)
    const sentOrder: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        sentOrder.push(url.split('/').slice(-2, -1)[0])
        return jsonResponse(200, { id: 'x' })
      })
    )

    await sendQueuedTillActions()

    expect(sentOrder).toEqual([oldest.orderId, newest.orderId])
  })

  it('stops the pass and reports networkDown when a request never reaches the server, leaving it and later ones queued', async () => {
    const a = tillAction({ queuedAt: '2026-12-23T10:00:00.000Z' })
    const b = tillAction({ queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedTillAction(a)
    await saveQueuedTillAction(b)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      })
    )

    const result = await sendQueuedTillActions()

    expect(result.networkDown).toBe(true)
    expect(result.sent).toEqual([])
    const stillQueued = await listQueuedTillActions()
    expect(stillQueued.map((x) => x.orderId).sort()).toEqual([a.orderId, b.orderId].sort())
  })

  it('removes a queued till action on any definite rejection — nothing more retrying can do', async () => {
    const a = tillAction({ action: 'hand-over' })
    await saveQueuedTillAction(a)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: 'This order has already been handed over' })))

    const result = await sendQueuedTillActions()

    expect(result).toEqual({ sent: [], failed: [a.orderId], networkDown: false })
    expect(await listQueuedTillActions()).toHaveLength(0)
  })
})
