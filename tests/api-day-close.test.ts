import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { dayRangeForLabel } from '../src/lib/cairoDay'
import { GET as getDayClose, POST as closeDay } from '../src/app/api/till/day-close/route'

// D2: each test uses its own past business day, so other tests' orders never mix in.
const createdOrderIds: string[] = []
const restoreMustChange: { id: string; value: boolean }[] = []
let accountId = ''
let eventId = ''
let itemId = ''
const users: Record<string, string> = {}

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } })
  await prisma.dayClose.deleteMany({ where: { accountId, dayLabel: { startsWith: '2025-' } } })
  for (const { id, value } of restoreMustChange) await prisma.user.update({ where: { id }, data: { mustChangePassword: value } })
})

beforeAll(async () => {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  accountId = account.id
  eventId = (await prisma.event.findFirstOrThrow({ where: { accountId, isCurrent: true } })).id
  itemId = (await prisma.menuItem.findFirstOrThrow({ where: { accountId } })).id
  for (const username of ['owner', 'omar', 'sara']) {
    const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId, username } } })
    users[username] = user.id
    if (user.mustChangePassword) {
      restoreMustChange.push({ id: user.id, value: true })
      await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: false } })
    }
  }
})

async function cookie(username: string, slug = 'choco') {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })
  return `session=${await createSessionToken({ userId: user.id, accountId: account.id, role: user.role, mustChangePassword: false })}`
}

async function makeOrder(day: string, data: Record<string, unknown>, minutesIntoDay = 60) {
  const range = dayRangeForLabel(day, 5)!
  const order = await prisma.order.create({
    data: {
      accountId, eventId, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
      code: `CH-Z${crypto.randomUUID().slice(0, 5).toUpperCase()}`, totalCents: 4500, subtotalCents: 4500,
      placedAt: new Date(range.start.getTime() + minutesIntoDay * 60_000),
      lines: { create: [{ menuItemId: itemId, nameSnapshot: 'Hot Chocolate', unitPriceCents: 4500, qty: 1 }] },
      ...data,
    },
  })
  createdOrderIds.push(order.id)
  return order
}

async function view(day: string, who = 'omar') {
  const response = await getDayClose(new Request(`http://localhost/api/till/day-close?slug=choco&day=${day}`, { headers: { cookie: await cookie(who) } }))
  return { status: response.status, body: await response.json() }
}

async function close(day: string, body: Record<string, unknown>, who = 'omar') {
  const response = await closeDay(new Request('http://localhost/api/till/day-close', {
    method: 'POST', headers: { cookie: await cookie(who) }, body: JSON.stringify({ slug: 'choco', day, ...body }),
  }))
  return { status: response.status, body: await response.json() }
}

describe('dayRangeForLabel (D2)', () => {
  it('gives the business day that started on that date', () => {
    expect(dayRangeForLabel('2026-12-22', 5)).toEqual({ start: new Date('2026-12-22T03:00:00Z'), end: new Date('2026-12-23T03:00:00Z'), label: '2026-12-22' })
  })
})

describe('GET /api/till/day-close (D2)', () => {
  it('shows the cash expected from each person, what each waiter owes, and orders to check', async () => {
    const day = '2025-01-10'
    await makeOrder(day, { status: 'PAID', paidAt: new Date(), paidById: users.omar, createdById: users.omar, collectedAt: new Date() })
    await makeOrder(day, { status: 'PAID', paidAt: new Date(), paidById: users.omar, totalCents: 3000 }) // paid, not handed over
    await makeOrder(day, { status: 'PAID', paidAt: new Date(), paidById: users.owner, collectedAt: new Date(), arrivedLate: true }) // flagged
    await makeOrder(day, { createdById: users.sara }) // waiter owes
    await makeOrder(day, {}) // customer, not paid
    await makeOrder(day, { status: 'CANCELLED', cancelledAt: new Date(), paidById: users.omar }) // never counted
    await makeOrder('2025-01-11', { status: 'PAID', paidAt: new Date(), paidById: users.omar }) // another day

    const { status, body } = await view(day)
    expect(status).toBe(200)
    expect(body.day.label).toBe(day)
    expect(body.summary.cashByPerson).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: users.omar, totalCents: 7500, orders: 2 }),
        expect.objectContaining({ userId: users.owner, totalCents: 4500, orders: 1 }),
      ])
    )
    expect(body.summary.expectedCents).toBe(12000)
    expect(body.summary.waitersOwe).toEqual([expect.objectContaining({ userId: users.sara, totalCents: 4500, orders: 1 })])
    expect(body.summary.notPaid).toHaveLength(1)
    expect(body.summary.notHandedOver).toHaveLength(1)
    expect(body.summary.flagged).toHaveLength(1)
    expect(body.close).toBeNull()
  })

  it('refuses a waiter (403) and another business (404)', async () => {
    expect((await view('2025-01-10', 'sara')).status).toBe(403)
    const other = await getDayClose(new Request('http://localhost/api/till/day-close?slug=morabba3-9&day=2025-01-10', { headers: { cookie: await cookie('omar') } }))
    expect(other.status).toBe(404)
  })

  it('refuses a malformed day', async () => {
    expect((await view('yesterday')).status).toBe(400)
  })
})

describe('POST /api/till/day-close (D2)', () => {
  it('saves a fixed record with who, when, counted cash and the difference', async () => {
    const day = '2025-02-10'
    await makeOrder(day, { status: 'PAID', paidAt: new Date(), paidById: users.omar, collectedAt: new Date() })
    const { status, body } = await close(day, { countedCents: 4000 })
    expect(status).toBe(201)
    expect(body.close).toMatchObject({ dayLabel: day, closedById: users.omar, countedCents: 4000, expectedCents: 4500, differenceCents: -500 })
    expect(new Date(body.close.closedAt).getTime()).toBeGreaterThan(Date.now() - 60_000)

    const again = await close(day, { countedCents: 4500 })
    expect(again.status).toBe(409)
    expect(again.body.close.countedCents).toBe(4000)
  })

  it('lets the owner close too', async () => {
    const { status } = await close('2025-02-11', { countedCents: 0 }, 'owner')
    expect(status).toBe(201)
  })

  it('warns about unpaid waiter orders and saves nothing until confirmed', async () => {
    const day = '2025-02-12'
    await makeOrder(day, { createdById: users.sara })
    const warned = await close(day, { countedCents: 0 })
    expect(warned.status).toBe(409)
    expect(warned.body.warning).toMatch(/waiter/i)
    expect(await prisma.dayClose.findFirst({ where: { accountId, dayLabel: day } })).toBeNull()

    const confirmed = await close(day, { countedCents: 0, acknowledgeUnpaid: true })
    expect(confirmed.status).toBe(201)
    expect(confirmed.body.close.summary.waitersOwe).toHaveLength(1)
  })

  it('refuses a negative or non-integer cash count', async () => {
    expect((await close('2025-02-13', { countedCents: -1 })).status).toBe(400)
    expect((await close('2025-02-13', { countedCents: 10.5 })).status).toBe(400)
  })

  it('lists orders that arrive after closing, without changing the saved record', async () => {
    const day = '2025-02-14'
    await makeOrder(day, { status: 'PAID', paidAt: new Date(), paidById: users.omar, collectedAt: new Date() })
    const closed = await close(day, { countedCents: 4500 })
    expect(closed.status).toBe(201)

    // Taken during that day on a phone that was offline, but received after the day was closed.
    const late = await makeOrder(day, { status: 'PAID', paidAt: new Date(), paidById: users.omar, receivedAt: new Date(Date.now() + 1000) }, 120)

    const { body } = await view(day)
    expect(body.close.expectedCents).toBe(4500)
    expect(body.close.summary.expectedCents).toBe(4500)
    expect(body.arrivedAfterClosing.map((o: { id: string }) => o.id)).toEqual([late.id])
    expect(body.summary.expectedCents).toBe(9000) // the live figure includes it, shown separately
  })
})
