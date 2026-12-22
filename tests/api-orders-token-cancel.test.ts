import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/orders/[token]/cancel/route'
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
  return { account, order }
}

async function cleanup(orderId: string) {
  await prisma.orderLine.deleteMany({ where: { orderId } })
  await prisma.order.delete({ where: { id: orderId } })
}

function cancelRequest(token: string) {
  return POST(new Request(`http://localhost/api/orders/${token}/cancel`, { method: 'POST' }), { params: Promise.resolve({ token }) })
}

describe('POST /api/orders/[token]/cancel', () => {
  it('cancels a PLACED order', async () => {
    const { order } = await createTestOrder('choco')
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.status).toBe('CANCELLED')
      const updated = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(updated.status).toBe('CANCELLED')
      expect(updated.cancelledAt).not.toBeNull()
    } finally {
      await cleanup(order.id)
    }
  })

  it('includes collectedAt in the response, matching the shape the ticket page polls for', async () => {
    const { order } = await createTestOrder('choco')
    try {
      const response = await cancelRequest(order.token)
      const body = await response.json()
      expect(body).toHaveProperty('collectedAt')
    } finally {
      await cleanup(order.id)
    }
  })

  it('returns 404 for an unknown token', async () => {
    const response = await cancelRequest(crypto.randomUUID())
    expect(response.status).toBe(404)
  })

  it('refuses to cancel a CLAIMED order and leaves it untouched', async () => {
    const { order } = await createTestOrder('choco', { status: 'CLAIMED' })
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(409)
      const unchanged = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(unchanged.status).toBe('CLAIMED')
      expect(unchanged.version).toBe(0)
      expect(unchanged.cancelledAt).toBeNull()
    } finally {
      await cleanup(order.id)
    }
  })

  it('refuses to cancel a PAID order and leaves it untouched', async () => {
    const { order } = await createTestOrder('choco', { status: 'PAID' })
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(409)
      const unchanged = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(unchanged.status).toBe('PAID')
      expect(unchanged.version).toBe(0)
      expect(unchanged.cancelledAt).toBeNull()
    } finally {
      await cleanup(order.id)
    }
  })

  it('returns 409 on an already-cancelled order instead of erroring, and leaves it untouched', async () => {
    const { order } = await createTestOrder('choco', { status: 'CANCELLED' })
    try {
      const response = await cancelRequest(order.token)
      expect(response.status).toBe(409)
      const unchanged = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(unchanged.status).toBe('CANCELLED')
      expect(unchanged.version).toBe(0)
      expect(unchanged.cancelledAt).toBeNull()
    } finally {
      await cleanup(order.id)
    }
  })

  it("never affects a different account's order, even one placed the same way at the same time", async () => {
    const { order: chocoOrder } = await createTestOrder('choco')
    const { order: morabba3Order } = await createTestOrder('morabba3-9')
    try {
      const response = await cancelRequest(chocoOrder.token)
      expect(response.status).toBe(200)
      const other = await prisma.order.findUniqueOrThrow({ where: { token: morabba3Order.token } })
      expect(other.status).toBe('PLACED')
      expect(other.version).toBe(0)
      expect(other.cancelledAt).toBeNull()
    } finally {
      await cleanup(chocoOrder.id)
      await cleanup(morabba3Order.id)
    }
  })

  it('resolves two simultaneous cancel requests for the same token to one success and one clean 409', async () => {
    const { order } = await createTestOrder('choco')
    try {
      const [first, second] = await Promise.all([cancelRequest(order.token), cancelRequest(order.token)])
      const statuses = [first.status, second.status].sort()
      expect(statuses).toEqual([200, 409])
      const updated = await prisma.order.findUniqueOrThrow({ where: { token: order.token } })
      expect(updated.status).toBe('CANCELLED')
      expect(updated.version).toBe(1)
    } finally {
      await cleanup(order.id)
    }
  })
})
