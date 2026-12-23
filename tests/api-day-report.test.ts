import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { computeTotals } from '../src/lib/totals'
import { dayRangeForLabel } from '../src/lib/cairoDay'
import { csvCell } from '../src/lib/dayReport'
import { GET as report } from '../src/app/api/admin/report/route'
import { GET as reportCsv } from '../src/app/api/admin/report/csv/route'

// D3: a fixed past day, so nothing else lands on it.
const DAY = '2025-04-10'
const created: string[] = []
let accountId = ''
let eventId = ''
let itemId = ''
const users: Record<string, string> = {}

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: created } } })
})

type Line = { name: string; unitPriceCents: number; qty: number; isGift?: boolean }

async function makeOrder(day: string, lines: Line[], data: Record<string, unknown> = {}) {
  const range = dayRangeForLabel(day, 5)!
  const staffDiscount = data.staffDiscount === true
  const totals = computeTotals(lines.map((l) => ({ unitPriceCents: l.unitPriceCents, qty: l.qty, isGift: l.isGift === true })), staffDiscount, staffDiscount ? 30 : 0)
  const order = await prisma.order.create({
    data: {
      accountId, eventId, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
      code: `CH-R${crypto.randomUUID().slice(0, 5).toUpperCase()}`, placedAt: new Date(range.start.getTime() + 3_600_000),
      ...totals, discountPct: staffDiscount ? 30 : 0,
      lines: { create: lines.map((l) => ({ menuItemId: itemId, nameSnapshot: l.name, unitPriceCents: l.unitPriceCents, qty: l.qty, isGift: l.isGift === true })) },
      ...data,
    },
  })
  created.push(order.id)
  return order
}

async function ownerCookie(slug = 'choco') {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const owner = await prisma.user.findFirstOrThrow({ where: { accountId: account.id, role: 'OWNER' } })
  return `session=${await createSessionToken({ userId: owner.id, accountId: account.id, role: 'OWNER', mustChangePassword: false })}`
}

beforeAll(async () => {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  accountId = account.id
  eventId = (await prisma.event.findFirstOrThrow({ where: { accountId, isCurrent: true } })).id
  itemId = (await prisma.menuItem.findFirstOrThrow({ where: { accountId } })).id
  for (const username of ['omar', 'sara']) users[username] = (await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId, username } } })).id

  const latte = { name: 'لاتيه', unitPriceCents: 4500 }
  const mocha = { name: '=HYPERLINK("http://x")', unitPriceCents: 5000 }
  // Counter order: 2 paid lattes + 1 gift latte, staff discount 30%.
  await makeOrder(DAY, [{ ...latte, qty: 2 }, { ...latte, qty: 1, isGift: true }], { status: 'PAID', paidAt: new Date(), paidById: users.omar, createdById: users.omar, staffDiscount: true })
  // Customer order, paid.
  await makeOrder(DAY, [{ ...mocha, qty: 1 }], { status: 'PAID', paidAt: new Date(), paidById: users.omar })
  // Waiter order not paid yet.
  await makeOrder(DAY, [{ ...latte, qty: 1 }], { createdById: users.sara })
  // Voided.
  await makeOrder(DAY, [{ ...latte, qty: 1 }], { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: users.omar, cancelReason: 'Wrong drink' })
  // Another day: never in this report.
  await makeOrder('2025-04-11', [{ ...latte, qty: 5 }], { status: 'PAID', paidAt: new Date(), paidById: users.omar })
})

async function getReport(day: string, cookie?: string) {
  const response = await report(new Request(`http://localhost/api/admin/report?slug=choco&period=day&day=${day}`, { headers: { cookie: cookie ?? (await ownerCookie()) } }))
  return { status: response.status, body: await response.json() }
}

describe('GET /api/admin/report?period=day (D3)', () => {
  it('has money taken, owed, paid orders, drinks out, gifts, discount and voids for any day', async () => {
    const { status, body } = await getReport(DAY)
    expect(status).toBe(200)
    expect(body.day).toBe(DAY)
    const r = body.report
    expect(r.moneyTakenCents).toBe(6300 + 5000)
    expect(r.owedByWaitersCents).toBe(4500)
    expect(r.paidOrders).toBe(2)
    expect(r.drinksOut).toBe(4)
    expect(r.gifts).toEqual({ cups: 1, valueCents: 4500 })
    expect(r.staffDiscount).toEqual({ orders: 1, cents: 2700 })
    expect(r.voids).toEqual([expect.objectContaining({ by: 'Omar', reason: 'Wrong drink', totalCents: 4500 })])
  })

  it('has a table per drink and per staff member', async () => {
    const r = (await getReport(DAY)).body.report
    expect(r.perDrink).toEqual(
      expect.arrayContaining([
        { name: 'لاتيه', paidQty: 2, giftQty: 1, listValueCents: 13500 },
        { name: '=HYPERLINK("http://x")', paidQty: 1, giftQty: 0, listValueCents: 5000 },
      ])
    )
    expect(r.perStaff).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Omar', paidOrders: 1, moneyCents: 6300, owedCents: 0 }),
        expect.objectContaining({ name: 'Customer', paidOrders: 1, moneyCents: 5000 }),
        expect.objectContaining({ name: 'Sara', paidOrders: 0, owedCents: 4500 }),
      ])
    )
  })

  it('checks money taken + gifts + staff discount = value at list price', async () => {
    const r = (await getReport(DAY)).body.report
    expect(r.check).toEqual({ moneyTakenCents: 11300, giftCents: 4500, discountCents: 2700, listValueCents: 18500, ok: true })
  })

  it('says mismatch when the paid orders do not add up', async () => {
    const day = '2025-04-12'
    const order = await makeOrder(day, [{ name: 'Tea', unitPriceCents: 2000, qty: 1 }], { status: 'PAID', paidAt: new Date(), paidById: users.omar })
    await prisma.order.update({ where: { id: order.id }, data: { totalCents: 1500 } })
    expect((await getReport(day)).body.report.check.ok).toBe(false)
  })

  it('works for an old day and refuses a malformed one', async () => {
    expect((await getReport('2019-01-01')).status).toBe(200)
    expect((await getReport('2025-13-40')).status).toBe(400)
  })

  it("is the owner's only: 404 for another business", async () => {
    const response = await report(new Request(`http://localhost/api/admin/report?slug=morabba3-9&period=day&day=${DAY}`, { headers: { cookie: await ownerCookie() } }))
    expect(response.status).toBe(404)
  })
})

describe('GET /api/admin/report/csv (D3)', () => {
  it('opens in Excel with Arabic names and is safe from formula injection', async () => {
    const response = await reportCsv(new Request(`http://localhost/api/admin/report/csv?slug=choco&day=${DAY}`, { headers: { cookie: await ownerCookie() } }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(response.headers.get('content-disposition')).toContain(`report-choco-${DAY}.csv`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]) // UTF-8 byte order mark for Excel
    const text = new TextDecoder().decode(bytes)
    expect(text).toContain('لاتيه')
    expect(text).toContain(`"'=HYPERLINK(""http://x"")"`)
    expect(text).not.toMatch(/(^|,)=HYPERLINK/m)
    expect(text).toContain('\r\n')
    expect(text).toContain('"Check","OK"')
  })

  it('escapes every risky first character, but leaves numbers alone', () => {
    for (const risky of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) expect(csvCell(risky).startsWith(`"'`)).toBe(true)
    expect(csvCell(-5)).toBe('-5')
    expect(csvCell('45.00')).toBe('"45.00"')
  })
})
