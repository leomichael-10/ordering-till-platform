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

  it('removes a queued collect action once the fresh order shows it is already picked up (nothing lost, B8 review point 1)', async () => {
    const a = collect()
    await saveQueuedCollect(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(409, { error: 'This order has already been picked up', order: { collectedAt: '2026-12-23T10:00:00.000Z' } }))
    )

    const result = await sendQueuedCollects()

    expect(result).toEqual({ sent: [a.orderId], failed: [], networkDown: false })
    expect(await listQueuedCollects()).toHaveLength(0)
  })

  it.each([401, 403, 409, 429, 500])(
    'keeps a queued collect action with its reason on a real %i rejection — never dropped silently (B8 review points 1 and 2)',
    async (status) => {
      const a = collect()
      await saveQueuedCollect(a)
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(status, { error: 'This order changed', order: { collectedAt: null } })))

      const result = await sendQueuedCollects()

      expect(result).toEqual({ sent: [], failed: [a.orderId], networkDown: false })
      const stillQueued = await listQueuedCollects()
      expect(stillQueued).toHaveLength(1)
      expect(stillQueued[0].lastError).toBe('This order changed')
    }
  )

  it('takes the new version and retries a pickup when the cashier paid first (fix 4)', async () => {
    const a = collect({ version: 0 })
    await saveQueuedCollect(a)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: 'This order changed', order: { status: 'PAID', collectedAt: null, version: 1 } })))

    await sendQueuedCollects()

    const stillQueued = await listQueuedCollects()
    expect(stillQueued).toHaveLength(1)
    expect(stillQueued[0].version).toBe(1)
    expect(stillQueued[0].lastError).toBeUndefined()
  })

  it('keeps a pickup for a cancelled order visible instead of retrying it forever (fix 4)', async () => {
    const a = collect({ version: 0 })
    await saveQueuedCollect(a)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: 'This order was cancelled', order: { status: 'CANCELLED', collectedAt: null, version: 2 } })))

    await sendQueuedCollects()

    const stillQueued = await listQueuedCollects()
    expect(stillQueued[0].version).toBe(0)
    expect(stillQueued[0].lastError).toBe('This order was cancelled')
  })

  it('treats a timed-out request the same as a dropped connection, not a rejection (B8 review point 6)', async () => {
    const a = collect()
    await saveQueuedCollect(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('The operation was aborted.', 'AbortError')
      })
    )

    const result = await sendQueuedCollects()

    expect(result.networkDown).toBe(true)
    expect(await listQueuedCollects()).toHaveLength(1)
  })

  it('sends who actually tapped it, so the server can hold it if a different person is now signed in (B8 review point 5)', async () => {
    const a = collect({ tappedByUserId: 'user-sara' })
    await saveQueuedCollect(a)
    let sentBody: Record<string, unknown> = {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        sentBody = JSON.parse(init.body)
        return jsonResponse(200, { id: 'x' })
      })
    )

    await sendQueuedCollects()

    expect(sentBody.tappedByUserId).toBe('user-sara')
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

  it('removes a queued hand-over once the fresh order shows it is already handed over (nothing lost, B8 review point 1)', async () => {
    const a = tillAction({ action: 'hand-over' })
    await saveQueuedTillAction(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(409, { error: 'This order has already been handed over', order: { status: 'PAID', collectedAt: '2026-12-23T10:00:00.000Z' } })
      )
    )

    const result = await sendQueuedTillActions()

    expect(result).toEqual({ sent: [a.orderId], failed: [], networkDown: false })
    expect(await listQueuedTillActions()).toHaveLength(0)
  })

  it('removes a queued pay once the fresh order shows it is already paid (nothing lost, B8 review point 1)', async () => {
    const a = tillAction({ action: 'pay' })
    await saveQueuedTillAction(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(409, { error: 'This order changed or is already paid', order: { status: 'PAID', totalCents: 4500 } }))
    )

    const result = await sendQueuedTillActions()

    expect(result).toEqual({ sent: [a.orderId], failed: [], networkDown: false })
    expect(await listQueuedTillActions()).toHaveLength(0)
  })

  it.each([401, 403, 429, 500])(
    'keeps a queued hand-over with its reason on a real %i rejection — never dropped silently (B8 review points 1 and 2)',
    async (status) => {
      const a = tillAction({ action: 'hand-over' })
      await saveQueuedTillAction(a)
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse(status, { error: 'This order was cancelled', order: { status: 'CANCELLED', collectedAt: null } }))
      )

      const result = await sendQueuedTillActions()

      expect(result).toEqual({ sent: [], failed: [a.orderId], networkDown: false })
      const stillQueued = await listQueuedTillActions()
      expect(stillQueued).toHaveLength(1)
      expect(stillQueued[0].lastError).toBe('This order was cancelled')
    }
  )

  it('treats a timed-out request the same as a dropped connection, not a rejection (B8 review point 6)', async () => {
    const a = tillAction({ action: 'pay' })
    await saveQueuedTillAction(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new DOMException('The operation was aborted.', 'AbortError')
      })
    )

    const result = await sendQueuedTillActions()

    expect(result.networkDown).toBe(true)
    expect(await listQueuedTillActions()).toHaveLength(1)
  })

  it('sends who actually tapped it, so the server can hold it if a different person is now signed in (B8 review point 5)', async () => {
    const a = tillAction({ action: 'pay', tappedByUserId: 'user-omar' })
    await saveQueuedTillAction(a)
    let sentBody: Record<string, unknown> = {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        sentBody = JSON.parse(init.body)
        return jsonResponse(200, { id: 'x' })
      })
    )

    await sendQueuedTillActions()

    expect(sentBody.tappedByUserId).toBe('user-omar')
  })

  it('resends the total the cashier saw with a queued pay, so the server never charges a different amount (C6)', async () => {
    const a = tillAction({ action: 'pay', expectedTotalCents: 4500 })
    await saveQueuedTillAction(a)
    let sentBody: Record<string, unknown> = {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        sentBody = JSON.parse(init.body)
        return jsonResponse(200, { id: 'x' })
      })
    )

    await sendQueuedTillActions()

    expect(sentBody.expectedTotalCents).toBe(4500)
  })

  it('self-heals a pay stuck on a stale version left by a sibling hand-over for the same order, instead of losing the payment (B8 review point 3)', async () => {
    const a = tillAction({ action: 'pay', version: 3, expectedTotalCents: 4500 })
    await saveQueuedTillAction(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(409, { error: 'This order changed or is already paid', order: { status: 'PLACED', totalCents: 4500, version: 4 } })
      )
    )

    const result = await sendQueuedTillActions()

    // Not dropped, but not reported as a definite failure either — it will resend next pass
    // with the corrected version instead of needing anyone to look at it.
    expect(result.sent).toEqual([])
    const stillQueued = await listQueuedTillActions()
    expect(stillQueued).toHaveLength(1)
    expect(stillQueued[0].version).toBe(4)
    expect(stillQueued[0].lastError).toBeUndefined()
  })

  it('never auto-retries a pay whose amount has changed while it was queued — flags it for the cashier instead (B8 review point 3)', async () => {
    const a = tillAction({ action: 'pay', version: 3, expectedTotalCents: 4500 })
    await saveQueuedTillAction(a)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(409, { error: 'This order changed or is already paid', order: { status: 'PLACED', totalCents: 6000, version: 4 } })
      )
    )

    const result = await sendQueuedTillActions()

    expect(result).toEqual({ sent: [], failed: [a.orderId], networkDown: false })
    const stillQueued = await listQueuedTillActions()
    expect(stillQueued).toHaveLength(1)
    expect(stillQueued[0].version).toBe(3)
    expect(stillQueued[0].lastError).toMatch(/total changed/i)
  })

  it('sends a pay queued before a hand-over for the same order first, in the order they were tapped', async () => {
    const orderId = crypto.randomUUID()
    const pay = tillAction({ orderId, action: 'pay', queuedAt: '2026-12-23T10:00:00.000Z' })
    const handOver = tillAction({ orderId, action: 'hand-over', queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedTillAction(pay)
    await saveQueuedTillAction(handOver)
    const sentOrder: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        sentOrder.push(url.endsWith('/pay') ? 'pay' : 'hand-over')
        return jsonResponse(200, { id: 'x', status: 'PAID', collectedAt: null })
      })
    )

    await sendQueuedTillActions()

    expect(sentOrder).toEqual(['pay', 'hand-over'])
  })

  it('sends a hand-over queued before a pay for the same order first, in the order they were tapped — and both still succeed', async () => {
    const orderId = crypto.randomUUID()
    const handOver = tillAction({ orderId, action: 'hand-over', queuedAt: '2026-12-23T10:00:00.000Z' })
    const pay = tillAction({ orderId, action: 'pay', version: 1, expectedTotalCents: 4500, queuedAt: '2026-12-23T10:00:01.000Z' })
    await saveQueuedTillAction(handOver)
    await saveQueuedTillAction(pay)
    const sentOrder: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/hand-over')) {
          sentOrder.push('hand-over')
          return jsonResponse(200, { id: 'x', status: 'PLACED', collectedAt: '2026-12-23T10:00:02.000Z' })
        }
        sentOrder.push('pay')
        // The hand-over already bumped the real version past what this pay was queued with —
        // the order is still unpaid and the amount matches, so this must self-heal, not fail.
        return jsonResponse(409, { error: 'This order changed or is already paid', order: { status: 'PLACED', totalCents: 4500, version: 2 } })
      })
    )

    const result = await sendQueuedTillActions()

    expect(sentOrder).toEqual(['hand-over', 'pay'])
    expect(result.sent).toEqual([handOver.orderId])
    const stillQueued = await listQueuedTillActions()
    expect(stillQueued).toHaveLength(1)
    expect(stillQueued[0].action).toBe('pay')
    expect(stillQueued[0].version).toBe(2)
    expect(stillQueued[0].lastError).toBeUndefined()
  })
})
