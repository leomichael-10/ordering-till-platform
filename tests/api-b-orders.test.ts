import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/b/[slug]/orders/route'
import { prisma } from '../src/lib/prisma'

function orderRequest(slug: string, body: unknown, ip: string = crypto.randomUUID()) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/orders`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip },
    }),
    { params: Promise.resolve({ slug }) }
  )
}

describe('POST /api/b/[slug]/orders', () => {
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
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: true } })
    }
  })

  it('returns 429 after 10 order attempts from the same IP within a minute', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: choco.id, available: true, archived: false } })
    const ip = crypto.randomUUID()
    const createdTokens: string[] = []
    try {
      for (let i = 0; i < 10; i++) {
        const response = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] }, ip)
        createdTokens.push((await response.json()).token)
      }
      const eleventh = await orderRequest('choco', { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] }, ip)
      expect(eleventh.status).toBe(429)
    } finally {
      const orders = await prisma.order.findMany({ where: { token: { in: createdTokens } } })
      await prisma.orderLine.deleteMany({ where: { orderId: { in: orders.map((o) => o.id) } } })
      await prisma.order.deleteMany({ where: { token: { in: createdTokens } } })
    }
  })
})
