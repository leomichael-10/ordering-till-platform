import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { businessStats } from '../src/lib/staffStats'
import { dayRangeForLabel } from '../src/lib/cairoDay'

// D4: a cancelled (voided) order never counts as a hand-over.
const created: { orders: string[]; events: string[] } = { orders: [], events: [] }
afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: created.orders } } })
  await prisma.event.deleteMany({ where: { id: { in: created.events } } })
})

describe('businessStats hand-over counts (D4)', () => {
  it('excludes cancelled orders, by day and by event', async () => {
    const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username: 'omar' } } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: account.id } })
    const event = await prisma.event.create({ data: { accountId: account.id, name: 'D4 test event', isCurrent: false, staffDiscountPct: 30 } })
    created.events.push(event.id)
    const day = dayRangeForLabel('2025-03-01', 5)!
    const at = new Date(day.start.getTime() + 3_600_000)

    for (const status of ['PAID', 'CANCELLED'] as const) {
      const order = await prisma.order.create({
        data: {
          accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
          code: `CH-H${crypto.randomUUID().slice(0, 5).toUpperCase()}`, status, totalCents: 4500, subtotalCents: 4500,
          placedAt: at, paidAt: at, collectedAt: at, collectedById: omar.id, ...(status === 'CANCELLED' ? { cancelledAt: at } : {}),
          lines: { create: [{ menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: 4500, qty: 1 }] },
        },
      })
      created.orders.push(order.id)
    }

    const byDay = await businessStats(account.id, { kind: 'day', start: day.start, end: day.end })
    const byEvent = await businessStats(account.id, { kind: 'event', eventId: event.id })
    expect(byDay.staff.find((s) => s.userId === omar.id)?.handedOver).toBe(1)
    expect(byEvent.staff.find((s) => s.userId === omar.id)?.handedOver).toBe(1)
  })
})
