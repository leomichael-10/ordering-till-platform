import { describe, it, expect, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { createAdminToken } from '../src/lib/adminSession'
import middleware from '../src/middleware'
import { POST as createStaffOrder } from '../src/app/api/staff/orders/route'
import { GET as myToday } from '../src/app/api/staff/me/today/route'
import { GET as myOrders } from '../src/app/api/staff/me/orders/route'
import { POST as cancelOwnOrder } from '../src/app/api/staff/orders/[id]/cancel/route'
import { POST as collectOwnOrder } from '../src/app/api/staff/orders/[id]/collect/route'
import { GET as tillLookup } from '../src/app/api/till/lookup/route'
import { GET as printQueue } from '../src/app/api/till/print-queue/route'
import { POST as markPrinted } from '../src/app/api/till/orders/[id]/printed/route'
import { POST as handOver } from '../src/app/api/till/orders/[id]/hand-over/route'
import { POST as undoHandOver } from '../src/app/api/till/orders/[id]/hand-over/undo/route'
import { POST as pay } from '../src/app/api/till/orders/[id]/pay/route'
import { POST as payWaiter } from '../src/app/api/till/waiters/[waiterId]/pay/route'
import { POST as voidOrder } from '../src/app/api/till/orders/[id]/void/route'
import { GET as tillOrders } from '../src/app/api/till/orders/route'
import { POST as customerOrder } from '../src/app/api/b/[slug]/orders/route'
import { GET as adminOverview } from '../src/app/api/platform-admin/overview/route'
import { POST as adminSignIn } from '../src/app/api/platform-admin/session/route'
import { parseLookupQuery } from '../src/lib/lookupQuery'
import { cairoDayRange } from '../src/lib/cairoDay'
import { businessStats } from '../src/lib/staffStats'

const createdOrderIds: string[] = []
const resetMustChangePassword: { accountId: string; username: string }[] = []

afterAll(async () => {
  await prisma.orderLine.deleteMany({ where: { orderId: { in: createdOrderIds } } })
  await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } })
  await prisma.platformAdmin.deleteMany({ where: { username: { startsWith: 'test-admin-' } } })
  for (const { accountId, username } of resetMustChangePassword) {
    await prisma.user.update({ where: { accountId_username: { accountId, username } }, data: { mustChangePassword: true } })
  }
})

// Seeded cashiers start with mustChangePassword: true (the demo onboarding flow). These
// tests use them as ordinary signed-in cashiers who have already been through that flow,
// same as a real cashier would be after their first sign-in — so the database is brought
// in line with that, and put back by the afterAll above.
async function cookieFor(slug: string, username: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })
  if (user.mustChangePassword) {
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: false } })
    resetMustChangePassword.push({ accountId: account.id, username })
  }
  return createSessionToken({ userId: user.id, accountId: account.id, role: user.role, mustChangePassword: false })
}

function jsonRequest(url: string, cookie: string | undefined, body?: unknown, cookieName = 'session') {
  return new Request(`http://localhost${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': crypto.randomUUID(), ...(cookie ? { cookie: `${cookieName}=${cookie}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const idParams = (id: string) => ({ params: Promise.resolve({ id }) })
const waiterParams = (waiterId: string) => ({ params: Promise.resolve({ waiterId }) })

async function firstItem(slug: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  return prisma.menuItem.findFirstOrThrow({ where: { accountId: account.id, available: true, archived: false } })
}

async function waiterOrder(slug = 'choco', username = 'sara', staffDiscount = false) {
  const item = await firstItem(slug)
  const response = await createStaffOrder(
    jsonRequest('/api/staff/orders', await cookieFor(slug, username), {
      slug, idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 2 }], staffDiscount,
    })
  )
  const body = await response.json()
  if (body.id) createdOrderIds.push(body.id)
  return { response, body, item }
}

describe('waiter orders', () => {
  it('creates an unpaid (PLACED) order stamped with the waiter, with server totals and a QR token', async () => {
    const { response, body, item } = await waiterOrder()
    expect(response.status).toBe(201)
    expect(body.status).toBe('PLACED')
    expect(body.totalCents).toBe(item.priceCents * 2)
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(body.takenBy).toEqual({ name: 'Sara', role: 'WAITER' })
    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    const sara = await prisma.user.findFirstOrThrow({ where: { username: 'sara' } })
    expect(order.createdById).toBe(sara.id)
    expect(order.paidById).toBeNull()
    expect(order.paidAt).toBeNull()
  })

  it('creates a PAID order immediately for a cashier or owner ringing up the counter', async () => {
    const item = await firstItem('choco')
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'omar'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
      })
    )
    const body = await response.json()
    if (body.id) createdOrderIds.push(body.id)
    expect(response.status).toBe(201)
    expect(body.status).toBe('PAID')
    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    const omar = await prisma.user.findFirstOrThrow({ where: { username: 'omar' } })
    expect(order.createdById).toBe(omar.id)
    expect(order.paidById).toBe(omar.id)
    expect(order.paidAt).not.toBeNull()
  })

  it('applies the event staff discount when asked', async () => {
    // Sets its own percentage rather than relying on the seed fixture's 30%, so this test
    // keeps passing even if that fixture value ever changes.
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const originalPct = event.staffDiscountPct
    const testPct = 25
    await prisma.event.update({ where: { id: event.id }, data: { staffDiscountPct: testPct } })

    try {
      const { body, item } = await waiterOrder('choco', 'sara', true)
      expect(body.staffDiscount).toBe(true)
      expect(body.totalCents).toBe(item.priceCents * 2 - Math.round((testPct * item.priceCents * 2) / 100))
    } finally {
      await prisma.event.update({ where: { id: event.id }, data: { staffDiscountPct: originalPct } })
    }
  })

  it("returns 404 when a Choco waiter's session is used against Morabba3-9", async () => {
    const item = await firstItem('morabba3-9')
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'morabba3-9', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
      })
    )
    expect(response.status).toBe(404)
  })

  it("refuses another business's menu item", async () => {
    const foreign = await firstItem('morabba3-9')
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: foreign.id, qty: 1 }],
      })
    )
    expect(response.status).toBe(409)
  })

  it('refuses a reused idempotency key with different content, returning the existing order (409)', async () => {
    const item = await firstItem('choco')
    const cookie = await cookieFor('choco', 'sara')
    const idempotencyKey = crypto.randomUUID()
    const first = await createStaffOrder(
      jsonRequest('/api/staff/orders', cookie, { slug: 'choco', idempotencyKey, lines: [{ menuItemId: item.id, qty: 1 }] })
    )
    const firstBody = await first.json()
    createdOrderIds.push(firstBody.id)
    const second = await createStaffOrder(
      jsonRequest('/api/staff/orders', cookie, { slug: 'choco', idempotencyKey, lines: [{ menuItemId: item.id, qty: 2 }] })
    )
    expect(second.status).toBe(409)
    const secondBody = await second.json()
    expect(secondBody.order.id).toBe(firstBody.id)
    expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(1)
  })

  it("creates the order with the device's requested code when it is free", async () => {
    const item = await firstItem('choco')
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const requestedCode = `${choco.codePrefix}-W3W3`
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], requestedCode,
      })
    )
    expect(response.status).toBe(201)
    const body = await response.json()
    createdOrderIds.push(body.id)
    expect(body.code).toBe(requestedCode)
  })

  it("shows the waiter their own figures for today once the cashier takes the cash (sales count when paid, not when taken)", async () => {
    const before = await (await myToday(jsonRequest('/api/staff/me/today?slug=choco', await cookieFor('choco', 'sara')))).json()
    const { body } = await waiterOrder()
    const stillBefore = await (await myToday(jsonRequest('/api/staff/me/today?slug=choco', await cookieFor('choco', 'sara')))).json()
    expect(stillBefore.ordersTaken).toBe(before.ordersTaken)
    await pay(jsonRequest(`/api/till/orders/${body.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: body.version }), idParams(body.id))
    const after = await (await myToday(jsonRequest('/api/staff/me/today?slug=choco', await cookieFor('choco', 'sara')))).json()
    expect(after.ordersTaken).toBe(before.ordersTaken + 1)
    expect(after.salesCents).toBe(before.salesCents + body.totalCents)
  })

  it('shows the waiter their own owed figure for today, separately from sales', async () => {
    const before = await (await myToday(jsonRequest('/api/staff/me/today?slug=choco', await cookieFor('choco', 'sara')))).json()
    const { body } = await waiterOrder()
    const afterSend = await (await myToday(jsonRequest('/api/staff/me/today?slug=choco', await cookieFor('choco', 'sara')))).json()
    expect(afterSend.owedOrders).toBe(before.owedOrders + 1)
    expect(afterSend.owedCents).toBe(before.owedCents + body.totalCents)
    expect(afterSend.salesCents).toBe(before.salesCents)

    await pay(jsonRequest(`/api/till/orders/${body.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: body.version }), idParams(body.id))
    const afterPaid = await (await myToday(jsonRequest('/api/staff/me/today?slug=choco', await cookieFor('choco', 'sara')))).json()
    expect(afterPaid.owedOrders).toBe(before.owedOrders)
  })
})

describe('offline orders are never refused (B5)', () => {
  it('keeps the event and the exact time it was taken, even if a different event is current now', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await firstItem('choco')
    const takenEvent = await prisma.event.create({
      data: { accountId: choco.id, name: 'Last night', staffDiscountPct: 0, isCurrent: false },
    })
    const takenAt = new Date(Date.now() - 10 * 60 * 1000).toISOString()

    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
        eventId: takenEvent.id, takenAt,
      })
    )
    const body = await response.json()
    expect(response.status).toBe(201)
    createdOrderIds.push(body.id)
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    expect(stored.eventId).toBe(takenEvent.id)
    expect(stored.placedAt.toISOString()).toBe(takenAt)

    await prisma.event.delete({ where: { id: takenEvent.id } })
  })

  it('refuses an eventId that belongs to another account (404)', async () => {
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const theirEvent = await prisma.event.findFirstOrThrow({ where: { accountId: morabba3.id, isCurrent: true } })
    const item = await firstItem('choco')

    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
        eventId: theirEvent.id, takenAt: new Date().toISOString(),
      })
    )
    expect(response.status).toBe(404)
  })

  it('refuses a device time far enough in the past or future to be implausible', async () => {
    const item = await firstItem('choco')
    const tooOld = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
    const tooFuture = new Date(Date.now() + 60 * 60 * 1000).toISOString()

    for (const takenAt of [tooOld, tooFuture]) {
      const response = await createStaffOrder(
        jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
          slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], takenAt,
        })
      )
      expect(response.status).toBe(400)
    }
  })

  it('saves a late-arriving order anyway when a line has since been archived or repriced, using the current price and flagging the drift', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Was Available', priceCents: 1000 } })
    const takenAt = new Date(Date.now() - 5 * 60 * 1000).toISOString() // 5 minutes ago: "late"
    const offlineTotalCents = 1000 // what the device showed, at the old price, before syncing

    // The price changed, and the item was archived, between taking the order and it reaching the server.
    await prisma.menuItem.update({ where: { id: item.id }, data: { priceCents: 1500, archived: true, available: false } })

    try {
      const response = await createStaffOrder(
        jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
          slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], takenAt, offlineTotalCents,
        })
      )
      const body = await response.json()
      expect(response.status).toBe(201)
      createdOrderIds.push(body.id)
      expect(body.totalCents).toBe(1500) // the server's current price, never the stale client one
      expect(body.offlineTotalCents).toBe(1000) // what staff saw, kept so the mismatch can be flagged
      const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id }, include: { lines: true } })
      expect(stored.totalCents).toBe(1500)
      expect(stored.offlineTotalCents).toBe(1000)
      expect(stored.lines[0].unitPriceCents).toBe(1500)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it('counts a drifted offline order in businessStats, for the owner to see', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const before = await businessStats(choco.id, { kind: 'event', eventId: event.id })

    const item = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Drift Stat Item', priceCents: 1000 } })
    const takenAt = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    await prisma.menuItem.update({ where: { id: item.id }, data: { priceCents: 1200 } })

    try {
      const { body } = await (async () => {
        const response = await createStaffOrder(
          jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
            slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], takenAt, offlineTotalCents: 1000,
          })
        )
        return { body: await response.json() }
      })()
      createdOrderIds.push(body.id)

      const after = await businessStats(choco.id, { kind: 'event', eventId: event.id })
      expect(after.flaggedOrders).toBe(before.flaggedOrders + 1)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it('still refuses a dropped item at once (409) for an order with no sign of having been taken offline', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const item = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Freshly Sold Out', priceCents: 500, available: false } })

    try {
      const response = await createStaffOrder(
        jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
          slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
        })
      )
      expect(response.status).toBe(409)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it('never resolves another account\'s item, offline leniency or not', async () => {
    const theirItem = await firstItem('morabba3-9')
    const takenAt = new Date(Date.now() - 5 * 60 * 1000).toISOString()

    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: theirItem.id, qty: 1 }], takenAt,
      })
    )
    expect(response.status).toBe(409)
  })
})

describe('arrived-late orders do not print by themselves (B7)', () => {
  it('stamps an order taken more than 2 minutes ago as arrivedLate; a live order is not', async () => {
    const item = await firstItem('choco')
    const takenAt = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    const late = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], takenAt,
      })
    )
    const lateBody = await late.json()
    createdOrderIds.push(lateBody.id)
    expect(lateBody.arrivedLate).toBe(true)

    const live = await waiterOrder()
    expect(live.body.arrivedLate).toBe(false)
  })

  it('excludes a late-arriving order from the auto-print queue, so the till can show it as Arrived late instead', async () => {
    const item = await firstItem('choco')
    const takenAt = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], takenAt,
      })
    )
    const body = await response.json()
    createdOrderIds.push(body.id)

    const queue = await (await printQueue(jsonRequest('/api/till/print-queue?slug=choco', await cookieFor('choco', 'omar')))).json()
    expect(queue.orders.map((o: { id: string }) => o.id)).not.toContain(body.id)
  })

  it('excludes an order already picked up from the auto-print queue, whether or not it arrived late', async () => {
    const mine = await waiterOrder()
    await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: mine.body.version }),
      idParams(mine.body.id)
    )

    const queue = await (await printQueue(jsonRequest('/api/till/print-queue?slug=choco', await cookieFor('choco', 'omar')))).json()
    expect(queue.orders.map((o: { id: string }) => o.id)).not.toContain(mine.body.id)
  })
})

describe('gifts', () => {
  it('lets a cashier gift a line, excluding it from the total', async () => {
    const item = await firstItem('choco')
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'omar'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 2, isGift: true }],
      })
    )
    const body = await response.json()
    if (body.id) createdOrderIds.push(body.id)
    expect(response.status).toBe(201)
    expect(body.giftCents).toBe(item.priceCents * 2)
    expect(body.totalCents).toBe(0)
    expect(body.lines[0].isGift).toBe(true)
  })

  it('lets an owner gift a line too', async () => {
    const item = await firstItem('choco')
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'owner'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1, isGift: true }],
      })
    )
    const body = await response.json()
    if (body.id) createdOrderIds.push(body.id)
    expect(response.status).toBe(201)
    expect(body.giftCents).toBe(item.priceCents)
    expect(body.totalCents).toBe(0)
  })

  it('never lets a waiter gift a line, even when asked', async () => {
    const item = await firstItem('choco')
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 2, isGift: true }],
      })
    )
    const body = await response.json()
    if (body.id) createdOrderIds.push(body.id)
    expect(response.status).toBe(201)
    expect(body.giftCents).toBe(0)
    expect(body.totalCents).toBe(item.priceCents * 2)
    expect(body.lines[0].isGift).toBe(false)
  })
})

describe('the till', () => {
  it('does not let a waiter use the till', async () => {
    const response = await tillLookup(jsonRequest('/api/till/lookup?slug=choco&q=CH-0000', await cookieFor('choco', 'sara')))
    expect(response.status).toBe(403)
  })

  it('does not let a cashier who must change their password use the till, even with a token that claims otherwise', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    await prisma.user.update({ where: { id: omar.id }, data: { mustChangePassword: true } })
    const staleCookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: false })
    const response = await tillLookup(jsonRequest('/api/till/lookup?slug=choco&q=CH-0000', staleCookie))
    expect(response.status).toBe(403)
  })

  it('finds an order by the scanned URL, the bare token, and the code with or without prefix', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const suffix = body.code.split('-')[1]
    for (const q of [`https://example.com/o/${body.token}`, body.token, body.code, suffix.toLowerCase()]) {
      const response = await tillLookup(jsonRequest(`/api/till/lookup?slug=choco&q=${encodeURIComponent(q)}`, omar))
      expect(response.status).toBe(200)
      expect((await response.json()).id).toBe(body.id)
    }
  })

  it("returns 404 for another business's QR", async () => {
    const { body } = await waiterOrder('morabba3-9', 'mona')
    const response = await tillLookup(jsonRequest(`/api/till/lookup?slug=choco&q=${encodeURIComponent(`/o/${body.token}`)}`, await cookieFor('choco', 'omar')))
    expect(response.status).toBe(404)
  })

  it('finds an order by the code the device originally asked for, even after a fallback code was issued', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const order = await prisma.order.create({
      data: {
        accountId: choco.id, eventId: event.id, token: crypto.randomUUID(),
        code: `${choco.codePrefix}-R2R2`, requestedCode: `${choco.codePrefix}-Q1Q1`,
        idempotencyKey: crypto.randomUUID(),
      },
    })
    createdOrderIds.push(order.id)
    const response = await tillLookup(jsonRequest('/api/till/lookup?slug=choco&q=Q1Q1', await cookieFor('choco', 'omar')))
    expect(response.status).toBe(200)
    expect((await response.json()).id).toBe(order.id)
  })

  it('lets exactly one till claim the printing of an order', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const queue = await (await printQueue(jsonRequest('/api/till/print-queue?slug=choco', omar))).json()
    expect(queue.orders.map((o: { id: string }) => o.id)).toContain(body.id)

    const [first, second] = await Promise.all([
      markPrinted(jsonRequest(`/api/till/orders/${body.id}/printed`, omar, { slug: 'choco' }), idParams(body.id)),
      markPrinted(jsonRequest(`/api/till/orders/${body.id}/printed`, omar, { slug: 'choco' }), idParams(body.id)),
    ])
    const results = [(await first.json()).print, (await second.json()).print].sort()
    expect(results).toEqual([false, true])

    const after = await (await printQueue(jsonRequest('/api/till/print-queue?slug=choco', omar))).json()
    expect(after.orders.map((o: { id: string }) => o.id)).not.toContain(body.id)
  })

  it('hands an order over once, and refuses a second hand-over', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const first = await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, omar, { slug: 'choco' }), idParams(body.id))
    expect(first.status).toBe(200)
    const firstBody = await first.json()
    expect(firstBody.collectedBy).toBe('Omar')
    const second = await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, omar, { slug: 'choco' }), idParams(body.id))
    expect(second.status).toBe(409)
  })

  it("returns 404 when handing over another business's order", async () => {
    const { body } = await waiterOrder('morabba3-9', 'mona')
    const response = await handOver(
      jsonRequest(`/api/till/orders/${body.id}/hand-over`, await cookieFor('choco', 'omar'), { slug: 'choco' }),
      idParams(body.id)
    )
    expect(response.status).toBe(404)
  })

  it('undoes a hand-over within 60 seconds, version-checked', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const handed = await (await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, omar, { slug: 'choco' }), idParams(body.id))).json()
    expect(handed.collectedAt).not.toBeNull()

    const response = await undoHandOver(
      jsonRequest(`/api/till/orders/${body.id}/hand-over/undo`, omar, { slug: 'choco', version: handed.version }),
      idParams(body.id)
    )
    expect(response.status).toBe(200)
    const undone = await response.json()
    expect(undone.collectedAt).toBeNull()
    expect(undone.collectedBy).toBeNull()
  })

  it('refuses to undo a hand-over once 60 seconds have passed', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const handed = await (await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, omar, { slug: 'choco' }), idParams(body.id))).json()
    await prisma.order.update({ where: { id: body.id }, data: { collectedAt: new Date(Date.now() - 61_000) } })

    const response = await undoHandOver(
      jsonRequest(`/api/till/orders/${body.id}/hand-over/undo`, omar, { slug: 'choco', version: handed.version }),
      idParams(body.id)
    )
    expect(response.status).toBe(409)
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    expect(stored.collectedAt).not.toBeNull()
  })

  it('refuses to undo a stale version, returning the fresh order', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const handed = await (await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, omar, { slug: 'choco' }), idParams(body.id))).json()

    const response = await undoHandOver(
      jsonRequest(`/api/till/orders/${body.id}/hand-over/undo`, omar, { slug: 'choco', version: handed.version - 1 }),
      idParams(body.id)
    )
    expect(response.status).toBe(409)
    const conflictBody = await response.json()
    expect(conflictBody.order.version).toBe(handed.version)
  })

  it('refuses to undo an order that was never handed over', async () => {
    const { body } = await waiterOrder()
    const response = await undoHandOver(
      jsonRequest(`/api/till/orders/${body.id}/hand-over/undo`, await cookieFor('choco', 'omar'), { slug: 'choco', version: body.version }),
      idParams(body.id)
    )
    expect(response.status).toBe(409)
  })

  it("returns 404 undoing another business's hand-over", async () => {
    const { body } = await waiterOrder('morabba3-9', 'mona')
    const ahmed = await cookieFor('morabba3-9', 'ahmed')
    const handed = await (await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, ahmed, { slug: 'morabba3-9' }), idParams(body.id))).json()
    const response = await undoHandOver(
      jsonRequest(`/api/till/orders/${body.id}/hand-over/undo`, await cookieFor('choco', 'omar'), { slug: 'choco', version: handed.version }),
      idParams(body.id)
    )
    expect(response.status).toBe(404)
  })

  it("takes cash for a customer's own order once, at the current version", async () => {
    const item = await firstItem('choco')
    const placed = await customerOrder(
      jsonRequest('/api/b/choco/orders', undefined, { idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }] }),
      { params: Promise.resolve({ slug: 'choco' }) }
    )
    const { token } = await placed.json()
    const order = await prisma.order.findUniqueOrThrow({ where: { token } })
    createdOrderIds.push(order.id)
    const omar = await cookieFor('choco', 'omar')

    const first = await pay(jsonRequest(`/api/till/orders/${order.id}/pay`, omar, { slug: 'choco', version: order.version }), idParams(order.id))
    expect(first.status).toBe(200)
    expect((await first.json()).status).toBe('PAID')
    const again = await pay(jsonRequest(`/api/till/orders/${order.id}/pay`, omar, { slug: 'choco', version: order.version }), idParams(order.id))
    expect(again.status).toBe(409)
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: order.id } })
    expect(stored.createdById).toBeNull()
  })
})

describe('voiding an order', () => {
  it('lets a cashier void a paid order before hand-over, recording who, when and why', async () => {
    const { body } = await waiterOrder()
    const response = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, await cookieFor('choco', 'omar'), { slug: 'choco', version: body.version, reason: 'Wrong drink' }),
      idParams(body.id)
    )
    expect(response.status).toBe(200)
    const voided = await response.json()
    expect(voided.status).toBe('CANCELLED')
    expect(voided.cancelledBy).toBe('Omar')
    expect(voided.cancelReason).toBe('Wrong drink')
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    expect(stored.cancelledAt).not.toBeNull()
    expect(stored.version).toBe(body.version + 1)
  })

  it('queues a CANCELLED reprint when an already-printed order is voided', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    await markPrinted(jsonRequest(`/api/till/orders/${body.id}/printed`, omar, { slug: 'choco' }), idParams(body.id))

    const response = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, omar, { slug: 'choco', version: body.version, reason: 'Customer left' }),
      idParams(body.id)
    )
    expect(response.status).toBe(200)

    // Checked directly on the row, not through the (capped, oldest-first) print-queue list:
    // this test file creates many other unprinted orders, which would otherwise push this one
    // off the first page with no bearing on whether voiding it actually queued a reprint.
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    expect(stored.reprintReason).toBe('CANCELLED')

    const reprint = await markPrinted(jsonRequest(`/api/till/orders/${body.id}/printed`, omar, { slug: 'choco' }), idParams(body.id))
    expect((await reprint.json()).print).toBe(true)
    const again = await markPrinted(jsonRequest(`/api/till/orders/${body.id}/printed`, omar, { slug: 'choco' }), idParams(body.id))
    expect((await again.json()).print).toBe(false)
  })

  it('does not queue a reprint when an order voided before it was ever printed', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, omar, { slug: 'choco', version: body.version, reason: 'Never printed' }),
      idParams(body.id)
    )
    const stored = await prisma.order.findUniqueOrThrow({ where: { id: body.id } })
    expect(stored.reprintReason).toBeNull()
  })

  it('refuses to void a paid order without a reason (C10)', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const paid = await (await pay(jsonRequest(`/api/till/orders/${body.id}/pay`, omar, { slug: 'choco', version: body.version }), idParams(body.id))).json()
    expect(paid.status).toBe('PAID')
    for (const reason of ['   ', undefined]) {
      const response = await voidOrder(
        jsonRequest(`/api/till/orders/${body.id}/void`, omar, { slug: 'choco', version: paid.version, ...(reason === undefined ? {} : { reason }) }),
        idParams(body.id)
      )
      expect(response.status).toBe(400)
      expect((await response.json()).error).toMatch(/reason/i)
    }
    expect((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).status).toBe('PAID')
  })

  it('voids an unpaid order without a reason (C10)', async () => {
    const { body } = await waiterOrder()
    const response = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, await cookieFor('choco', 'omar'), { slug: 'choco', version: body.version }),
      idParams(body.id)
    )
    expect(response.status).toBe(200)
    const voided = await response.json()
    expect(voided.status).toBe('CANCELLED')
    expect(voided.cancelReason).toBeNull()
    expect(voided.cancelledBy).toBe('Omar')
  })

  it('refuses a second void of an already-cancelled order', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const first = await voidOrder(jsonRequest(`/api/till/orders/${body.id}/void`, omar, { slug: 'choco', version: body.version, reason: 'Mistake' }), idParams(body.id))
    expect(first.status).toBe(200)
    const second = await voidOrder(jsonRequest(`/api/till/orders/${body.id}/void`, omar, { slug: 'choco', version: body.version, reason: 'Mistake again' }), idParams(body.id))
    expect(second.status).toBe(409)
  })

  it('stops a cashier from voiding an order already handed over, but lets the owner', async () => {
    const { body } = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const handed = await (await handOver(jsonRequest(`/api/till/orders/${body.id}/hand-over`, omar, { slug: 'choco' }), idParams(body.id))).json()

    const cashierAttempt = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, omar, { slug: 'choco', version: handed.version, reason: 'Too late' }),
      idParams(body.id)
    )
    expect(cashierAttempt.status).toBe(409)
    // Still unpaid: a waiter's order can be handed over before it is paid.
    expect((await prisma.order.findUniqueOrThrow({ where: { id: body.id } })).status).toBe('PLACED')

    const ownerAttempt = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, await cookieFor('choco', 'owner'), { slug: 'choco', version: handed.version, reason: 'Owner override' }),
      idParams(body.id)
    )
    expect(ownerAttempt.status).toBe(200)
    expect((await ownerAttempt.json()).status).toBe('CANCELLED')
  })

  it("returns 404 when voiding another business's order", async () => {
    const { body } = await waiterOrder('morabba3-9', 'mona')
    const response = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, await cookieFor('choco', 'omar'), { slug: 'choco', version: body.version, reason: 'Not mine' }),
      idParams(body.id)
    )
    expect(response.status).toBe(404)
  })

  it('does not let a waiter void an order', async () => {
    const { body } = await waiterOrder()
    const response = await voidOrder(
      jsonRequest(`/api/till/orders/${body.id}/void`, await cookieFor('choco', 'sara'), { slug: 'choco', version: body.version, reason: 'Trying anyway' }),
      idParams(body.id)
    )
    expect(response.status).toBe(403)
  })
})

describe('the till order list', () => {
  function randomCode() {
    return `CH-${crypto.randomUUID().slice(0, 4).toUpperCase()}`
  }

  it('auto-cancels an unpaid self-order left 30 minutes with nobody ringing it up', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const stale = await prisma.order.create({
      data: {
        accountId: choco.id,
        eventId: event.id,
        token: crypto.randomUUID(),
        code: randomCode(),
        idempotencyKey: crypto.randomUUID(),
        placedAt: new Date(Date.now() - 31 * 60 * 1000),
      },
    })
    createdOrderIds.push(stale.id)

    const response = await tillOrders(jsonRequest('/api/till/orders?slug=choco', await cookieFor('choco', 'omar')))
    expect(response.status).toBe(200)

    const after = await prisma.order.findUniqueOrThrow({ where: { id: stale.id } })
    expect(after.status).toBe('CANCELLED')
    expect(after.cancelledById).toBeNull()
    expect(after.cancelledAt).not.toBeNull()
    expect(after.version).toBe(stale.version + 1)
  })

  it('leaves a self-order placed less than 30 minutes ago alone', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const fresh = await prisma.order.create({
      data: { accountId: choco.id, eventId: event.id, token: crypto.randomUUID(), code: randomCode(), idempotencyKey: crypto.randomUUID() },
    })
    createdOrderIds.push(fresh.id)

    await tillOrders(jsonRequest('/api/till/orders?slug=choco', await cookieFor('choco', 'omar')))

    expect((await prisma.order.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe('PLACED')
  })

  it('never auto-cancels a staff-taken order, however old', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const omarUser = await prisma.user.findFirstOrThrow({ where: { accountId: choco.id, username: 'omar' } })
    const staffTaken = await prisma.order.create({
      data: {
        accountId: choco.id,
        eventId: event.id,
        token: crypto.randomUUID(),
        code: randomCode(),
        idempotencyKey: crypto.randomUUID(),
        placedAt: new Date(Date.now() - 60 * 60 * 1000),
        createdById: omarUser.id,
        status: 'PAID',
      },
    })
    createdOrderIds.push(staffTaken.id)

    await tillOrders(jsonRequest('/api/till/orders?slug=choco', await cookieFor('choco', 'omar')))

    expect((await prisma.order.findUniqueOrThrow({ where: { id: staffTaken.id } })).status).toBe('PAID')
  })
})

describe('per-staff numbers', () => {
  it('counts sales, discounted orders and hand-overs per person for the Cairo day, once paid', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const day = cairoDayRange()
    const before = await businessStats(choco.id, { kind: 'day', ...day })
    const plain = await waiterOrder()
    const discounted = await waiterOrder('choco', 'sara', true)
    const omar = await cookieFor('choco', 'omar')
    const handedOver = await (await handOver(jsonRequest(`/api/till/orders/${plain.body.id}/hand-over`, omar, { slug: 'choco' }), idParams(plain.body.id))).json()
    await pay(jsonRequest(`/api/till/orders/${plain.body.id}/pay`, omar, { slug: 'choco', version: handedOver.version }), idParams(plain.body.id))
    await pay(jsonRequest(`/api/till/orders/${discounted.body.id}/pay`, omar, { slug: 'choco', version: discounted.body.version }), idParams(discounted.body.id))
    const after = await businessStats(choco.id, { kind: 'day', ...day })

    const saraBefore = before.staff.find((row) => row.username === 'sara')!
    const saraAfter = after.staff.find((row) => row.username === 'sara')!
    expect(saraAfter.ordersTaken - saraBefore.ordersTaken).toBe(2)
    expect(saraAfter.salesCents - saraBefore.salesCents).toBe(plain.body.totalCents + discounted.body.totalCents)
    expect(saraAfter.discountedOrders - saraBefore.discountedOrders).toBe(1)
    const omarBefore = before.staff.find((row) => row.username === 'omar')!
    const omarAfter = after.staff.find((row) => row.username === 'omar')!
    expect(omarAfter.handedOver - omarBefore.handedOver).toBe(1)
    expect(after.staff.some((row) => row.username === 'mona')).toBe(false)
  })

  it('shows what a waiter currently owes, separately from sales, until the cashier takes the cash', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const before = await businessStats(choco.id, { kind: 'event', eventId: (await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })).id })
    const unpaid = await waiterOrder()
    const afterTaken = await businessStats(choco.id, { kind: 'event', eventId: (await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })).id })

    const saraBefore = before.staff.find((row) => row.username === 'sara')!
    const saraAfterTaken = afterTaken.staff.find((row) => row.username === 'sara')!
    expect(saraAfterTaken.owedOrders - saraBefore.owedOrders).toBe(1)
    expect(saraAfterTaken.owedCents - saraBefore.owedCents).toBe(unpaid.body.totalCents)
    // Not counted as sales yet - it is owed, not taken.
    expect(saraAfterTaken.salesCents).toBe(saraBefore.salesCents)

    await pay(
      jsonRequest(`/api/till/orders/${unpaid.body.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: unpaid.body.version }),
      idParams(unpaid.body.id)
    )
    const afterPaid = await businessStats(choco.id, { kind: 'event', eventId: (await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })).id })
    const saraAfterPaid = afterPaid.staff.find((row) => row.username === 'sara')!
    expect(saraAfterPaid.owedOrders).toBe(saraBefore.owedOrders)
    expect(saraAfterPaid.salesCents - saraBefore.salesCents).toBe(unpaid.body.totalCents)
  })
})

describe("paying a waiter's orders together", () => {
  async function saraId() {
    return (await prisma.user.findFirstOrThrow({ where: { username: 'sara' } })).id
  }

  it('pays every one of a waiter’s unpaid orders in one call when no orderIds are given', async () => {
    const a = await waiterOrder()
    const b = await waiterOrder()
    const response = await payWaiter(
      jsonRequest(`/api/till/waiters/${await saraId()}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco' }),
      waiterParams(await saraId())
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    const paidIds = body.paid.map((o: { id: string }) => o.id)
    expect(paidIds).toEqual(expect.arrayContaining([a.body.id, b.body.id]))
    expect(body.totalCents).toBeGreaterThanOrEqual(a.body.totalCents + b.body.totalCents)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: a.body.id } })).status).toBe('PAID')
    expect((await prisma.order.findUniqueOrThrow({ where: { id: b.body.id } })).status).toBe('PAID')
  })

  it('pays only the selected orders when orderIds are given, leaving the rest owed', async () => {
    const a = await waiterOrder()
    const b = await waiterOrder()
    const response = await payWaiter(
      jsonRequest(`/api/till/waiters/${await saraId()}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', orderIds: [a.body.id] }),
      waiterParams(await saraId())
    )
    const body = await response.json()
    expect(body.paid.map((o: { id: string }) => o.id)).toEqual([a.body.id])
    expect(body.totalCents).toBe(a.body.totalCents)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: a.body.id } })).status).toBe('PAID')
    expect((await prisma.order.findUniqueOrThrow({ where: { id: b.body.id } })).status).toBe('PLACED')
  })

  it('is safe to retry: paying the same waiter again never pays an order twice', async () => {
    const a = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const first = await payWaiter(jsonRequest(`/api/till/waiters/${await saraId()}/pay`, omar, { slug: 'choco', orderIds: [a.body.id] }), waiterParams(await saraId()))
    const firstBody = await first.json()
    expect(firstBody.paid.map((o: { id: string }) => o.id)).toEqual([a.body.id])

    const second = await payWaiter(jsonRequest(`/api/till/waiters/${await saraId()}/pay`, omar, { slug: 'choco', orderIds: [a.body.id] }), waiterParams(await saraId()))
    expect(second.status).toBe(200)
    const secondBody = await second.json()
    expect(secondBody.paid).toEqual([])
    expect(secondBody.totalCents).toBe(0)
  })

  it("never pays another waiter's orders, or another business's", async () => {
    const choco = await waiterOrder('choco', 'sara')
    const morabba = await waiterOrder('morabba3-9', 'mona')
    const response = await payWaiter(
      jsonRequest(`/api/till/waiters/${await saraId()}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco' }),
      waiterParams(await saraId())
    )
    const body = await response.json()
    const paidIds = body.paid.map((o: { id: string }) => o.id)
    expect(paidIds).toContain(choco.body.id)
    expect(paidIds).not.toContain(morabba.body.id)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: morabba.body.id } })).status).toBe('PLACED')
  })

  it("returns 404 for a waiter id that is not this business's own waiter", async () => {
    const mona = await prisma.user.findFirstOrThrow({ where: { username: 'mona' } })
    const response = await payWaiter(
      jsonRequest(`/api/till/waiters/${mona.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco' }),
      waiterParams(mona.id)
    )
    expect(response.status).toBe(404)
  })
})

describe('my orders (a waiter’s own list)', () => {
  it("lists only this waiter's own orders for today, newest first", async () => {
    const mine = await waiterOrder()
    const omarsItem = await firstItem('choco')
    const omarsOrder = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'omar'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: omarsItem.id, qty: 1 }],
      })
    )
    const omarsBody = await omarsOrder.json()
    if (omarsBody.id) createdOrderIds.push(omarsBody.id)

    const response = await myOrders(jsonRequest('/api/staff/me/orders?slug=choco', await cookieFor('choco', 'sara')))
    expect(response.status).toBe(200)
    const body = await response.json()
    const ids = body.orders.map((o: { id: string }) => o.id)
    expect(ids[0]).toBe(mine.body.id)
    expect(ids).not.toContain(omarsBody.id)
  })

  it('a waiter can cancel their own unpaid order before it is picked up', async () => {
    const mine = await waiterOrder()
    const response = await cancelOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/cancel`, await cookieFor('choco', 'sara'), { slug: 'choco', version: mine.body.version }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.status).toBe('CANCELLED')
    expect(body.cancelledBy).toBe('Sara')
  })

  it('refuses to cancel an order already picked up', async () => {
    const mine = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const handed = await (await handOver(jsonRequest(`/api/till/orders/${mine.body.id}/hand-over`, omar, { slug: 'choco' }), idParams(mine.body.id))).json()
    const response = await cancelOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/cancel`, await cookieFor('choco', 'sara'), { slug: 'choco', version: handed.version }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(409)
  })

  it("refuses to cancel another waiter's order", async () => {
    const theirs = await waiterOrder('morabba3-9', 'mona')
    const response = await cancelOwnOrder(
      jsonRequest(`/api/staff/orders/${theirs.body.id}/cancel`, await cookieFor('choco', 'sara'), { slug: 'choco', version: theirs.body.version }),
      idParams(theirs.body.id)
    )
    expect(response.status).toBe(404)
  })

  it('refuses to cancel an order already paid this way (the cashier must void it instead)', async () => {
    const mine = await waiterOrder()
    await pay(jsonRequest(`/api/till/orders/${mine.body.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: mine.body.version }), idParams(mine.body.id))
    const response = await cancelOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/cancel`, await cookieFor('choco', 'sara'), { slug: 'choco', version: mine.body.version + 1 }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(409)
  })
})

describe('a waiter marks their own order picked up (B6)', () => {
  it('marks their own unpaid, not-yet-picked-up order as picked up', async () => {
    const mine = await waiterOrder()
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: mine.body.version }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.collectedAt).not.toBeNull()
    expect(body.collectedBy).toBe('Sara')
  })

  it('refuses to mark it picked up twice (409)', async () => {
    const mine = await waiterOrder()
    const first = await (
      await collectOwnOrder(
        jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: mine.body.version }),
        idParams(mine.body.id)
      )
    ).json()
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: first.version }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe('This order has already been picked up')
  })

  it("refuses to mark another waiter's order picked up (404)", async () => {
    const theirs = await waiterOrder('morabba3-9', 'mona')
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${theirs.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: theirs.body.version }),
      idParams(theirs.body.id)
    )
    expect(response.status).toBe(404)
  })

  it('refuses a stale version (409), returning the fresh order', async () => {
    const mine = await waiterOrder()
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: mine.body.version + 5 }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe('This order changed')
    expect(body.order.id).toBe(mine.body.id)
  })

  it('marks an already-paid order picked up too (the cashier paid it before the waiter could), B8 review point 4', async () => {
    const mine = await waiterOrder()
    const paid = await (
      await pay(jsonRequest(`/api/till/orders/${mine.body.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: mine.body.version }), idParams(mine.body.id))
    ).json()
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), { slug: 'choco', version: paid.version }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.collectedAt).not.toBeNull()
  })
})

describe('cashier actions stay under whoever actually tapped them (B8 review point 5)', () => {
  it('refuses to record a pickup under a different person than who actually tapped it', async () => {
    const mine = await waiterOrder()
    const omar = await prisma.user.findFirstOrThrow({ where: { username: 'omar' } })
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), {
        slug: 'choco', version: mine.body.version, tappedByUserId: omar.id,
      }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.error).toMatch(/signed in/i)
  })

  it('records a pickup normally when the person who tapped it is still the one signed in', async () => {
    const mine = await waiterOrder()
    const sara = await prisma.user.findFirstOrThrow({ where: { username: 'sara' } })
    const response = await collectOwnOrder(
      jsonRequest(`/api/staff/orders/${mine.body.id}/collect`, await cookieFor('choco', 'sara'), {
        slug: 'choco', version: mine.body.version, tappedByUserId: sara.id,
      }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(200)
  })

  it('refuses to record a payment under a different cashier than who actually tapped Paid', async () => {
    const mine = await waiterOrder()
    const sara = await prisma.user.findFirstOrThrow({ where: { username: 'sara' } })
    const response = await pay(
      jsonRequest(`/api/till/orders/${mine.body.id}/pay`, await cookieFor('choco', 'omar'), {
        slug: 'choco', version: mine.body.version, tappedByUserId: sara.id,
      }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.error).toMatch(/signed in/i)
  })

  it('records a payment normally when the cashier who tapped Paid is still the one signed in', async () => {
    const mine = await waiterOrder()
    const omar = await prisma.user.findFirstOrThrow({ where: { username: 'omar' } })
    const response = await pay(
      jsonRequest(`/api/till/orders/${mine.body.id}/pay`, await cookieFor('choco', 'omar'), {
        slug: 'choco', version: mine.body.version, tappedByUserId: omar.id,
      }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(200)
  })

  it('refuses to record a hand-over under a different cashier than who actually tapped it', async () => {
    const mine = await waiterOrder()
    const sara = await prisma.user.findFirstOrThrow({ where: { username: 'sara' } })
    const response = await handOver(
      jsonRequest(`/api/till/orders/${mine.body.id}/hand-over`, await cookieFor('choco', 'omar'), {
        slug: 'choco', tappedByUserId: sara.id,
      }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.error).toMatch(/signed in/i)
  })

  it('records a hand-over normally when the cashier who tapped it is still the one signed in', async () => {
    const mine = await waiterOrder()
    const omar = await prisma.user.findFirstOrThrow({ where: { username: 'omar' } })
    const response = await handOver(
      jsonRequest(`/api/till/orders/${mine.body.id}/hand-over`, await cookieFor('choco', 'omar'), {
        slug: 'choco', tappedByUserId: omar.id,
      }),
      idParams(mine.body.id)
    )
    expect(response.status).toBe(200)
  })
})

describe('orders are never sent as the wrong person (B9)', () => {
  it('refuses to create an order when whoever is signed in now is not who actually took it', async () => {
    const item = await firstItem('choco')
    const omar = await prisma.user.findFirstOrThrow({ where: { username: 'omar' } })
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
        takenByUserId: omar.id,
      })
    )
    expect(response.status).toBe(403)
    const body = await response.json()
    expect(body.error).toMatch(/signed in/i)
    expect(body.id).toBeUndefined()
  })

  it('creates the order normally when the person recorded as having taken it is still the one signed in', async () => {
    const item = await firstItem('choco')
    const sara = await prisma.user.findFirstOrThrow({ where: { username: 'sara' } })
    const response = await createStaffOrder(
      jsonRequest('/api/staff/orders', await cookieFor('choco', 'sara'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }],
        takenByUserId: sara.id,
      })
    )
    expect(response.status).toBe(201)
    const body = await response.json()
    createdOrderIds.push(body.id)
  })
})

describe('middleware sends each role to its own screen', () => {
  function requestFor(path: string, cookie: string) {
    const request = new NextRequest(new URL(path, 'http://localhost'))
    request.cookies.set('session', cookie)
    return request
  }

  it('sends a waiter from the till to the waiter screen', async () => {
    const cookie = await createSessionToken({ userId: 'u', accountId: 'a', role: 'WAITER', mustChangePassword: false })
    expect((await middleware(requestFor('/choco/till', cookie))).headers.get('location')).toContain('/choco/waiter')
    expect((await middleware(requestFor('/choco/admin', cookie))).headers.get('location')).toContain('/choco/waiter')
    expect((await middleware(requestFor('/choco/waiter', cookie))).status).toBe(200)
  })

  it('sends a cashier from the waiter screen to the till', async () => {
    const cookie = await createSessionToken({ userId: 'u', accountId: 'a', role: 'CASHIER', mustChangePassword: false })
    expect((await middleware(requestFor('/choco/waiter', cookie))).headers.get('location')).toContain('/choco/till')
  })
})

describe('the cross-business admin', () => {
  it('signs in with its own login and sees every linked business', async () => {
    const response = await adminSignIn(jsonRequest('/api/platform-admin/session', undefined, { username: 'admin', password: process.env.SEED_PLATFORM_ADMIN_PASSWORD }))
    expect(response.status).toBe(200)
    const cookie = /admin_session=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')![1]
    const overview = await (await adminOverview(jsonRequest('/api/platform-admin/overview', cookie, undefined, 'admin_session'))).json()
    expect(overview.businesses.map((b: { slug: string }) => b.slug).sort()).toEqual(['choco', 'morabba3-9'])
  })

  it('rejects a wrong password', async () => {
    const response = await adminSignIn(jsonRequest('/api/platform-admin/session', undefined, { username: 'admin', password: 'wrong-password' }))
    expect(response.status).toBe(401)
  })

  it('shows an admin only the businesses linked to it', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const admin = await prisma.platformAdmin.create({
      data: { username: `test-admin-${crypto.randomUUID()}`, displayName: 'Test', passwordHash: 'x', accounts: { create: { accountId: choco.id } } },
    })
    const overview = await (await adminOverview(jsonRequest('/api/platform-admin/overview', await createAdminToken(admin.id), undefined, 'admin_session'))).json()
    expect(overview.businesses.map((b: { slug: string }) => b.slug)).toEqual(['choco'])
  })

  it('does not accept a staff session as an admin session', async () => {
    const response = await adminOverview(jsonRequest('/api/platform-admin/overview', await cookieFor('choco', 'owner'), undefined, 'admin_session'))
    expect(response.status).toBe(401)
  })
})

describe('parseLookupQuery', () => {
  it('reads URLs, tokens and codes', () => {
    const token = 'abcdefghijklmnopqrstuv'
    expect(parseLookupQuery(`https://x.app/o/${token}?a=1`, 'CH')).toEqual({ token })
    expect(parseLookupQuery(token, 'CH')).toEqual({ token })
    expect(parseLookupQuery(' ch-4k7p ', 'CH')).toEqual({ code: 'CH-4K7P' })
    expect(parseLookupQuery('4k7p', 'CH')).toEqual({ code: 'CH-4K7P' })
    expect(parseLookupQuery('', 'CH')).toBeNull()
    expect(parseLookupQuery('<script>', 'CH')).toBeNull()
  })
})

describe('cairoDayRange', () => {
  it('covers the Cairo calendar day, in winter and in summer time', () => {
    expect(cairoDayRange(new Date('2026-12-17T21:30:00Z'))).toMatchObject({
      label: '2026-12-17', start: new Date('2026-12-16T22:00:00Z'), end: new Date('2026-12-17T22:00:00Z'),
    })
    expect(cairoDayRange(new Date('2026-07-01T22:30:00Z'))).toMatchObject({
      label: '2026-07-02', start: new Date('2026-07-01T21:00:00Z'), end: new Date('2026-07-02T21:00:00Z'),
    })
  })
})
