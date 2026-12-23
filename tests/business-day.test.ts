import { describe, it, expect, afterAll } from 'vitest'
import { businessDayRange, DEFAULT_DAY_START_HOUR } from '../src/lib/cairoDay'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { PATCH as patchAccount } from '../src/app/api/admin/account/route'
import { GET as myToday } from '../src/app/api/staff/me/today/route'

describe('businessDayRange (D1)', () => {
  it('starts the day at 5:00 Cairo by default', () => {
    expect(DEFAULT_DAY_START_HOUR).toBe(5)
  })

  it('keeps a night past midnight in the same business day (winter, UTC+2)', () => {
    // 02:00 Cairo on 23 Dec still belongs to the day of 22 Dec.
    expect(businessDayRange(new Date('2026-12-23T00:00:00Z'), 5)).toEqual({
      start: new Date('2026-12-22T03:00:00Z'),
      end: new Date('2026-12-23T03:00:00Z'),
      label: '2026-12-22',
    })
  })

  it('starts a new day at exactly 5:00 Cairo', () => {
    expect(businessDayRange(new Date('2026-12-23T03:00:00Z'), 5).label).toBe('2026-12-23')
    expect(businessDayRange(new Date('2026-12-23T02:59:59Z'), 5).label).toBe('2026-12-22')
  })

  it('follows summer time (UTC+3)', () => {
    // 04:59 Cairo on 1 July is still 30 June's business day.
    expect(businessDayRange(new Date('2026-07-01T01:59:00Z'), 5)).toEqual({
      start: new Date('2026-06-30T02:00:00Z'),
      end: new Date('2026-07-01T02:00:00Z'),
      label: '2026-06-30',
    })
  })

  it('uses another start hour when the owner sets one', () => {
    expect(businessDayRange(new Date('2026-12-23T00:00:00Z'), 0).label).toBe('2026-12-23')
    expect(businessDayRange(new Date('2026-12-23T05:00:00Z'), 8)).toMatchObject({ label: '2026-12-22', start: new Date('2026-12-22T06:00:00Z') })
  })
})

describe('the day start hour is an owner setting (D1)', () => {
  let chocoId = ''
  afterAll(async () => {
    if (chocoId) await prisma.account.update({ where: { id: chocoId }, data: { dayStartHour: 5 } })
  })

  async function ownerCookie() {
    const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    chocoId = account.id
    const owner = await prisma.user.findFirstOrThrow({ where: { accountId: account.id, role: 'OWNER' } })
    return createSessionToken({ userId: owner.id, accountId: account.id, role: 'OWNER', mustChangePassword: false })
  }

  function patch(cookie: string, body: unknown) {
    return patchAccount(new Request('http://localhost/api/admin/account', { method: 'PATCH', headers: { cookie: `session=${cookie}` }, body: JSON.stringify(body) }))
  }

  it('defaults to 5 and can be changed by the owner', async () => {
    const cookie = await ownerCookie()
    expect((await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })).dayStartHour).toBe(5)
    const response = await patch(cookie, { slug: 'choco', dayStartHour: 6 })
    expect(response.status).toBe(200)
    expect((await response.json()).dayStartHour).toBe(6)
  })

  it('refuses an hour outside 0-23', async () => {
    const cookie = await ownerCookie()
    for (const dayStartHour of [-1, 24, 4.5, '5']) {
      expect((await patch(cookie, { slug: 'choco', dayStartHour })).status).toBe(400)
    }
  })
})

describe("a waiter's today uses the business day (D1)", () => {
  const created: string[] = []
  let restore: { id: string; mustChange: boolean } | null = null
  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: created } } })
    if (restore) await prisma.user.update({ where: { id: restore.id }, data: { mustChangePassword: restore.mustChange } })
  })

  it('counts an order from just after the day started, not one from just before', async () => {
    const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const waiter = await prisma.user.findFirstOrThrow({ where: { accountId: account.id, username: 'sara' } })
    restore = { id: waiter.id, mustChange: waiter.mustChangePassword }
    await prisma.user.update({ where: { id: waiter.id }, data: { mustChangePassword: false } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: account.id } })
    const day = businessDayRange(new Date(), account.dayStartHour)

    const before = await (await myToday(new Request('http://localhost/api/staff/me/today?slug=choco', {
      headers: { cookie: `session=${await createSessionToken({ userId: waiter.id, accountId: account.id, role: 'WAITER', mustChangePassword: false })}` },
    }))).json()
    expect(before.day).toBe(day.label)

    for (const placedAt of [new Date(day.start.getTime() + 60_000), new Date(day.start.getTime() - 60_000)]) {
      const order = await prisma.order.create({
        data: {
          accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
          code: `CH-D${crypto.randomUUID().slice(0, 4).toUpperCase()}`, createdById: waiter.id, placedAt,
          status: 'PAID', paidAt: placedAt, totalCents: 1000, subtotalCents: 1000,
          lines: { create: [{ menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: 1000, qty: 1 }] },
        },
      })
      created.push(order.id)
    }

    const after = await (await myToday(new Request('http://localhost/api/staff/me/today?slug=choco', {
      headers: { cookie: `session=${await createSessionToken({ userId: waiter.id, accountId: account.id, role: 'WAITER', mustChangePassword: false })}` },
    }))).json()
    expect(after.ordersTaken - before.ordersTaken).toBe(1)
    expect(after.salesCents - before.salesCents).toBe(1000)
  })
})
