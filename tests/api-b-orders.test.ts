import { describe, it, expect, afterEach } from 'vitest'
import { POST } from '../src/app/api/b/[slug]/orders/route'
import { prisma } from '../src/lib/prisma'

function orderRequest(slug: string, body: unknown, ip: string = crypto.randomUUID(), browserId?: string) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/orders`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'x-forwarded-for': ip, ...(browserId ? { cookie: `rl_id=${browserId}` } : {}) },
    }),
    { params: Promise.resolve({ slug }) }
  )
}

describe('POST /api/b/[slug]/orders', () => {
  // A finally block inside a test body never runs if the test itself times out and the
  // runner tears the test down first; afterEach is a separate hook the runner always
  // invokes, so rate-limit-hit cleanup below doesn't depend on a test's own promise finishing.
  const rateLimitKeysToClean: string[] = []
  afterEach(async () => {
    while (rateLimitKeysToClean.length) {
      await prisma.rateLimitHit.deleteMany({ where: { key: rateLimitKeysToClean.pop() } })
    }
  })

  it('creates an order with server-computed totals and price snapshots', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 2 }] })
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.totalCents).toBe(item.priceCents * 2)
    const order = await prisma.order.findUniqueOrThrow({ where: { token: body.token }, include: { lines: true } })
    try {
      expect(order.accountId).toBe(choco.id)
      expect(order.lines[0].unitPriceCents).toBe(item.priceCents)
      expect(order.lines[0].nameSnapshot).toBe(item.name)
    } finally {
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it('replays the same order on a repeated idempotency key instead of creating a second', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const idempotencyKey = crypto.randomUUID()
    const first = await orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] })
    const second = await orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] })
    const firstBody = await first.json()
    const secondBody = await second.json()
    try {
      expect(secondBody.token).toBe(firstBody.token)
      expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(1)
    } finally {
      const order = await prisma.order.findUniqueOrThrow({ where: { idempotencyKey } })
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it('resolves a true concurrent double-submit (same idempotency key, simultaneous requests) to one order, not a 500', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const idempotencyKey = crypto.randomUUID()
    const body = { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] }
    const [first, second] = await Promise.all([orderRequest('choco', body), orderRequest('choco', body)])
    expect([first.status, second.status]).toEqual([201, 201])
    const firstBody = await first.json()
    const secondBody = await second.json()
    try {
      expect(secondBody.token).toBe(firstBody.token)
      expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(1)
    } finally {
      const order = await prisma.order.findUniqueOrThrow({ where: { idempotencyKey } })
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it('returns 409 with the existing order when the same idempotency key is reused with different content', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const idempotencyKey = crypto.randomUUID()
    const first = await orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] })
    const second = await orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: item.id, qty: 2 }] })
    expect(first.status).toBe(201)
    expect(second.status).toBe(409)
    const firstBody = await first.json()
    const secondBody = await second.json()
    try {
      expect(secondBody.token).toBe(firstBody.token)
      expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(1)
    } finally {
      const order = await prisma.order.findUniqueOrThrow({ where: { idempotencyKey } })
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it("creates the order with the device's requested code when that code is free", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const requestedCode = `${choco.codePrefix}-Z9Z9`
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], requestedCode })
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.code).toBe(requestedCode)
    const order = await prisma.order.findUniqueOrThrow({ where: { token: body.token } })
    try {
      expect(order.requestedCode).toBe(requestedCode)
    } finally {
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it("falls back to a generated code when the device's requested code is already taken in this event", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const requestedCode = `${choco.codePrefix}-Q7Q7`
    const blocker = await prisma.order.create({
      data: { accountId: choco.id, eventId: event.id, token: crypto.randomUUID(), code: requestedCode, idempotencyKey: crypto.randomUUID() },
    })
    try {
      const response = await orderRequest('choco', {
        idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], requestedCode,
      })
      expect(response.status).toBe(201)
      const body = await response.json()
      expect(body.code).not.toBe(requestedCode)
      const order = await prisma.order.findUniqueOrThrow({ where: { token: body.token } })
      try {
        expect(order.requestedCode).toBe(requestedCode)
      } finally {
        await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
        await prisma.order.delete({ where: { id: order.id } })
      }
    } finally {
      await prisma.order.delete({ where: { id: blocker.id } })
    }
  })

  it("returns 404 when an idempotency key already belongs to a different account", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const idempotencyKey = crypto.randomUUID()
    const existing = await prisma.order.create({
      data: { accountId: choco.id, eventId: event.id, token: crypto.randomUUID(), code: `CH-TEST`, idempotencyKey },
    })
    try {
      const response = await orderRequest('morabba3-9', { idempotencyKey, lines: [{ menuItemId: 'irrelevant', qty: 1 }] })
      expect(response.status).toBe(404)
    } finally {
      await prisma.order.delete({ where: { id: existing.id } })
    }
  })

  it("rejects an order containing another account's menu item (dropped-item 409), and creates nothing", async () => {
    const chocoItem = await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' } } })
    const response = await orderRequest('morabba3-9', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: chocoItem.id, qty: 1 }] })
    expect(response.status).toBe(409)
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const leaked = await prisma.order.findFirst({ where: { accountId: morabba3.id, lines: { some: { menuItemId: chocoItem.id } } } })
    expect(leaked).toBeNull()
  })

  it("does not leak another account's menu item name in the dropped-item 409", async () => {
    const chocoItem = await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' } } })
    const response = await orderRequest('morabba3-9', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: chocoItem.id, qty: 1 }] })
    const body = await response.json()
    expect(body.name).toBeUndefined()
  })

  it("resolves a true concurrent double-submit across two different accounts to one order and one 404, never leaking the winner's order to the loser", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const chocoItem = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const morabba3Item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: morabba3.id, available: true, archived: false } })
    const idempotencyKey = crypto.randomUUID()
    const [chocoResponse, morabba3Response] = await Promise.all([
      orderRequest('choco', { idempotencyKey, lines: [{ menuItemId: chocoItem.id, qty: 1 }] }),
      orderRequest('morabba3-9', { idempotencyKey, lines: [{ menuItemId: morabba3Item.id, qty: 1 }] }),
    ])
    const statuses = [chocoResponse.status, morabba3Response.status].sort()
    try {
      expect(statuses).toEqual([201, 404])
      const winner = [chocoResponse, morabba3Response].find((r) => r.status === 201)!
      const winnerBody = await winner.json()
      const order = await prisma.order.findUniqueOrThrow({ where: { idempotencyKey } })
      expect(order.token).toBe(winnerBody.token)
    } finally {
      const order = await prisma.order.findUnique({ where: { idempotencyKey } })
      if (order) {
        await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
        await prisma.order.delete({ where: { id: order.id } })
      }
    }
  })

  it('never gifts a line for a customer, even when the request asks for it', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 2, isGift: true }] })
    expect(response.status).toBe(201)
    const body = await response.json()
    expect(body.totalCents).toBe(item.priceCents * 2)
    const order = await prisma.order.findUniqueOrThrow({ where: { token: body.token }, include: { lines: true } })
    try {
      expect(order.giftCents).toBe(0)
      expect(order.lines[0].isGift).toBe(false)
    } finally {
      await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
      await prisma.order.delete({ where: { id: order.id } })
    }
  })

  it('rejects a cart with more than 50 lines', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const lines = Array.from({ length: 51 }, () => ({ menuItemId: item.id, qty: 1 }))
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines })
    expect(response.status).toBe(400)
  })

  it('rejects a line with qty over 99', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 100 }] })
    expect(response.status).toBe(400)
  })

  it('rejects an idempotency key over 100 characters', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const response = await orderRequest('choco', { idempotencyKey: 'x'.repeat(101), lines: [{ menuItemId: item.id, qty: 1 }] })
    expect(response.status).toBe(400)
  })

  it('rejects an order when the account has no current event at all', async () => {
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: morabba3.id, available: true, archived: false } })
    const currentEvent = await prisma.event.findFirst({ where: { accountId: morabba3.id, isCurrent: true } })
    if (currentEvent) {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: false } })
    }
    try {
      const response = await orderRequest('morabba3-9', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] })
      expect(response.status).toBe(409)
    } finally {
      if (currentEvent) {
        await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: true } })
      }
    }
  })

  it('rejects an empty cart', async () => {
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [] })
    expect(response.status).toBe(400)
  })

  it('rejects a zero or negative qty', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 0 }] })
    expect(response.status).toBe(400)
  })

  it('rejects a non-integer qty', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id } })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1.5 }] })
    expect(response.status).toBe(400)
  })

  it('rejects an order when the current event has ordering closed', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: false } })
    try {
      const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] })
      expect(response.status).toBe(409)
      // E4: the cart can tell "ordering is closed" apart from any other refusal.
      expect((await response.json()).closed).toBe(true)
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: true } })
    }
  })

  it('returns 429 after 10 order attempts from the same browser within a minute', async () => {
    const browserId = crypto.randomUUID()
    const key = `orders:${browserId}`
    rateLimitKeysToClean.push(key)
    // Looping 10 real order-creation requests against a remote database made this test flaky
    // under load (TestTimeoutError); seed the browser's own 10 hits directly and assert only
    // on what the 11th request does, matching the per-IP ceiling test below.
    await prisma.rateLimitHit.createMany({ data: Array.from({ length: 10 }, () => ({ key })) })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID() }, crypto.randomUUID(), browserId)
    expect(response.status).toBe(429)
  })

  it('still allows an order with no browser cookie yet, and sets one for next time', async () => {
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: (await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' }, available: true, archived: false } })).id, qty: 1 }] })
    expect(response.status).toBe(201)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('rl_id=')
    expect(setCookie).toContain('HttpOnly')
    const { token } = await response.json()
    const order = await prisma.order.findUniqueOrThrow({ where: { token } })
    await prisma.orderLine.deleteMany({ where: { orderId: order.id } })
    await prisma.order.delete({ where: { id: order.id } })
  })

  it('returns 429 once the per-IP ceiling of 200 order attempts in a minute is reached, ahead of the per-browser limit', async () => {
    const ip = crypto.randomUUID()
    const key = `orders-ip:${ip}`
    rateLimitKeysToClean.push(key)
    // Reaching 200 real attempts would take this test well past any sane timeout against a
    // real database, so the ceiling's own 200 hits are seeded directly; the behaviour under
    // test is what the 201st request does, not how the first 200 got recorded.
    await prisma.rateLimitHit.createMany({ data: Array.from({ length: 200 }, () => ({ key })) })
    const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID() }, ip)
    expect(response.status).toBe(429)
  })
})
