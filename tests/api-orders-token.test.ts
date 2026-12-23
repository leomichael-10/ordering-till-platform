import { describe, it, expect } from 'vitest'
import { GET } from '../src/app/api/orders/[token]/route'
import { prisma } from '../src/lib/prisma'

async function createTestOrder(slug: string, overrides: Partial<{ status: 'PLACED' | 'CLAIMED' | 'PAID' | 'CANCELLED' }> = {}) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const order = await prisma.order.create({
    data: {
      accountId: account.id,
      eventId: event.id,
      token: crypto.randomUUID(),
      code: `TS-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      idempotencyKey: crypto.randomUUID(),
      subtotalCents: 1000,
      totalCents: 1000,
      ...overrides,
    },
  })
  await prisma.orderLine.create({
    data: { orderId: order.id, nameSnapshot: 'Test Drink', unitPriceCents: 1000, qty: 1 },
  })
  return { account, order }
}

async function cleanup(orderId: string) {
  await prisma.orderLine.deleteMany({ where: { orderId } })
  await prisma.order.delete({ where: { id: orderId } })
}

function getRequest(token: string) {
  return GET(new Request(`http://localhost/api/orders/${token}`), { params: Promise.resolve({ token }) })
}

describe('GET /api/orders/[token]', () => {
  it('returns 404 for an unknown token', async () => {
    const response = await getRequest(crypto.randomUUID())
    expect(response.status).toBe(404)
  })

  it("returns the order's status, code, business name, currency, lines and totals", async () => {
    const { account, order } = await createTestOrder('choco')
    try {
      const response = await getRequest(order.token)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body).toMatchObject({
        token: order.token,
        code: order.code,
        status: 'PLACED',
        businessName: account.name,
        currency: account.currency,
        subtotalCents: 1000,
        totalCents: 1000,
      })
      expect(body.lines).toEqual([{ nameSnapshot: 'Test Drink', unitPriceCents: 1000, qty: 1, isGift: false }])
    } finally {
      await cleanup(order.id)
    }
  })

  it('returns multiple lines in a stable, deterministic order (insertion order), not database-arbitrary order', async () => {
    const { order } = await createTestOrder('choco')
    const second = await prisma.orderLine.create({
      data: { orderId: order.id, nameSnapshot: 'Second Drink', unitPriceCents: 500, qty: 1 },
    })
    try {
      const body = await (await getRequest(order.token)).json()
      expect(body.lines.map((l: { nameSnapshot: string }) => l.nameSnapshot)).toEqual(['Test Drink', 'Second Drink'])
    } finally {
      await prisma.orderLine.delete({ where: { id: second.id } })
      await cleanup(order.id)
    }
  })

  it('returns a non-PLACED status verbatim', async () => {
    const { order } = await createTestOrder('choco', { status: 'CANCELLED' })
    try {
      const body = await (await getRequest(order.token)).json()
      expect(body.status).toBe('CANCELLED')
    } finally {
      await cleanup(order.id)
    }
  })

  it("returns only the requested order's own data, never another account's, when both exist", async () => {
    const { account: choco, order: chocoOrder } = await createTestOrder('choco')
    const { account: morabba3, order: morabba3Order } = await createTestOrder('morabba3-9')
    try {
      const chocoBody = await (await getRequest(chocoOrder.token)).json()
      const morabba3Body = await (await getRequest(morabba3Order.token)).json()
      expect(chocoBody.businessName).toBe(choco.name)
      expect(chocoBody.code).toBe(chocoOrder.code)
      expect(morabba3Body.businessName).toBe(morabba3.name)
      expect(morabba3Body.code).toBe(morabba3Order.code)
    } finally {
      await cleanup(chocoOrder.id)
      await cleanup(morabba3Order.id)
    }
  })
})

describe('accent colour on the ticket (F2)', () => {
  it('the ticket carries the business accent colour', async () => {
    const { account, order } = await createTestOrder('choco')
    try {
      await prisma.account.update({ where: { id: account.id }, data: { accentColor: '#1e3a8a' } })
      const response = await GET(new Request(`http://localhost/api/orders/${order.token}`), { params: Promise.resolve({ token: order.token }) })
      expect((await response.json()).accentColor).toBe('#1e3a8a')
    } finally {
      await prisma.account.update({ where: { id: account.id }, data: { accentColor: null } })
      await cleanup(order.id)
    }
  })
})
