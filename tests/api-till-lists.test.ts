import { describe, it, expect, afterAll, beforeAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { GET as tillOrders } from '../src/app/api/till/orders/route'

const createdOrderIds: string[] = []
const resetMustChangePassword: string[] = []

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } })
  for (const id of resetMustChangePassword) await prisma.user.update({ where: { id }, data: { mustChangePassword: true } })
})

async function cookieFor(slug: string, username: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })
  if (user.mustChangePassword) {
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: false } })
    resetMustChangePassword.push(user.id)
  }
  return createSessionToken({ userId: user.id, accountId: account.id, role: user.role, mustChangePassword: false })
}

type Lists = {
  toPay: { id: string }[]
  toHandOver: { id: string; lines: unknown[]; placedAt: string }[]
  waiters: { id: string; name: string; totalCents: number; orders: { id: string }[] }[]
  done: { id: string }[]
  counts: { toPay: number; toHandOver: number; waiters: number; done: number }
}

async function lists(slug = 'choco', username = 'omar'): Promise<Lists> {
  const response = await tillOrders(new Request(`http://localhost/api/till/orders?slug=${slug}`, { headers: { cookie: `session=${await cookieFor(slug, username)}` } }))
  expect(response.status).toBe(200)
  return response.json()
}

let accountId: string
let eventId: string
let saraId: string
let omarId: string
let itemId: string

async function makeOrder(data: Record<string, unknown>, minutesAgo = 1) {
  const order = await prisma.order.create({
    data: {
      accountId, eventId, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
      code: `CH-L${crypto.randomUUID().slice(0, 5).toUpperCase()}`, totalCents: 4500, subtotalCents: 4500,
      placedAt: new Date(Date.now() - minutesAgo * 60_000),
      lines: { create: [{ menuItemId: itemId, nameSnapshot: 'Hot Chocolate', unitPriceCents: 4500, qty: 1 }] },
      ...data,
    },
  })
  createdOrderIds.push(order.id)
  return order
}

beforeAll(async () => {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  accountId = account.id
  eventId = (await prisma.event.findFirstOrThrow({ where: { accountId, isCurrent: true } })).id
  saraId = (await prisma.user.findFirstOrThrow({ where: { accountId, username: 'sara' } })).id
  omarId = (await prisma.user.findFirstOrThrow({ where: { accountId, username: 'omar' } })).id
  itemId = (await prisma.menuItem.findFirstOrThrow({ where: { accountId } })).id
})

describe('GET /api/till/orders lists with counts (C4)', () => {
  it('puts each order in the right list', async () => {
    const customerUnpaid = await makeOrder({})
    const waiterUnpaid = await makeOrder({ createdById: saraId })
    const counterPaid = await makeOrder({ createdById: omarId, status: 'PAID', paidAt: new Date() })
    const handedOver = await makeOrder({ createdById: omarId, status: 'PAID', paidAt: new Date(), collectedAt: new Date() })
    const cancelled = await makeOrder({ status: 'CANCELLED', cancelledAt: new Date() })

    const result = await lists()
    const ids = (list: { id: string }[]) => list.map((o) => o.id)
    expect(ids(result.toPay)).toContain(customerUnpaid.id)
    expect(ids(result.toPay)).not.toContain(waiterUnpaid.id)
    expect(ids(result.toHandOver)).toEqual(expect.arrayContaining([waiterUnpaid.id, counterPaid.id]))
    expect(ids(result.toHandOver)).not.toContain(customerUnpaid.id)
    expect(ids(result.toHandOver)).not.toContain(handedOver.id)
    const sara = result.waiters.find((w) => w.id === saraId)!
    expect(sara.name).toBe('Sara')
    expect(ids(sara.orders)).toContain(waiterUnpaid.id)
    expect(sara.totalCents).toBe(sara.orders.length * 4500)
    expect(ids(result.done)).toEqual(expect.arrayContaining([handedOver.id, cancelled.id]))
    expect(result.counts.toPay).toBe(result.toPay.length)
    expect(result.counts.toHandOver).toBe(result.toHandOver.length)
    expect(result.counts.waiters).toBe(result.waiters.reduce((n, w) => n + w.orders.length, 0))
  })

  it('lists what to hand over oldest first, with items', async () => {
    const older = await makeOrder({ createdById: omarId, status: 'PAID', paidAt: new Date() }, 20)
    const newer = await makeOrder({ createdById: omarId, status: 'PAID', paidAt: new Date() }, 2)
    const { toHandOver } = await lists()
    const index = (id: string) => toHandOver.findIndex((o) => o.id === id)
    expect(index(older.id)).toBeLessThan(index(newer.id))
    expect(toHandOver[index(older.id)].lines).toHaveLength(1)
    const times = toHandOver.map((o) => new Date(o.placedAt).getTime())
    expect(times).toEqual([...times].sort((a, b) => a - b))
  })

  it('never cuts off the first three lists, and keeps only the latest 50 done', async () => {
    for (let i = 0; i < 55; i++) {
      await makeOrder({ createdById: saraId })
      await makeOrder({ status: 'CANCELLED', cancelledAt: new Date() })
    }
    const result = await lists()
    expect(result.toHandOver.length).toBeGreaterThanOrEqual(55)
    expect(result.waiters.find((w) => w.id === saraId)!.orders.length).toBeGreaterThanOrEqual(55)
    expect(result.done).toHaveLength(50)
    expect(result.counts.done).toBeGreaterThanOrEqual(110 / 2)
  })

  it("never shows another business's orders", async () => {
    const mine = await makeOrder({})
    const result = await lists('morabba3-9', 'ahmed')
    const all = [...result.toPay, ...result.toHandOver, ...result.done, ...result.waiters.flatMap((w) => w.orders)].map((o) => o.id)
    expect(all).not.toContain(mine.id)
  })
})
