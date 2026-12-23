import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { POST as createStaffOrder } from '../src/app/api/staff/orders/route'
import { PATCH as editOrder } from '../src/app/api/till/orders/[id]/route'
import { POST as pay } from '../src/app/api/till/orders/[id]/pay/route'
import { POST as markPrinted } from '../src/app/api/till/orders/[id]/printed/route'

const createdOrderIds: string[] = []
const restorePrices: { id: string; priceCents: number }[] = []
const resetMustChangePassword: string[] = []

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } })
  for (const { id, priceCents } of restorePrices) await prisma.menuItem.update({ where: { id }, data: { priceCents } })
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

function request(url: string, cookie: string, body: unknown, method = 'POST') {
  return new Request(`http://localhost${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', cookie: `session=${cookie}` },
    body: JSON.stringify(body),
  })
}

const idParams = (id: string) => ({ params: Promise.resolve({ id }) })

async function items(slug = 'choco') {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  return prisma.menuItem.findMany({ where: { accountId: account.id, available: true, archived: false }, orderBy: { sortOrder: 'asc' } })
}

async function waiterOrder() {
  const [first, second] = await items()
  const response = await createStaffOrder(
    request('/api/staff/orders', await cookieFor('choco', 'sara'), {
      slug: 'choco', idempotencyKey: crypto.randomUUID(),
      lines: [{ menuItemId: first.id, qty: 2 }, { menuItemId: second.id, qty: 1 }], staffDiscount: false,
    })
  )
  const body = await response.json()
  createdOrderIds.push(body.id)
  return body
}

async function edit(id: string, body: Record<string, unknown>, slug = 'choco', username = 'omar') {
  return editOrder(request(`/api/till/orders/${id}`, await cookieFor(slug, username), { slug, ...body }, 'PATCH'), idParams(id))
}

describe('PATCH /api/till/orders/[id] (C5)', () => {
  it('changes quantities, removes and adds drinks: old lines keep their price, new lines use the current one', async () => {
    const order = await waiterOrder()
    const [first, , third] = await items()
    restorePrices.push({ id: first.id, priceCents: first.priceCents }, { id: third.id, priceCents: third.priceCents })
    await prisma.menuItem.update({ where: { id: first.id }, data: { priceCents: first.priceCents + 1000 } })
    await prisma.menuItem.update({ where: { id: third.id }, data: { priceCents: 7700 } })
    const kept = order.lines.find((l: { menuItemId: string }) => l.menuItemId === first.id)

    const response = await edit(order.id, {
      version: order.version,
      lines: [{ lineId: kept.id, qty: 3, isGift: false }, { menuItemId: third.id, qty: 1, isGift: false }],
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.version).toBe(order.version + 1)
    expect(body.lines).toHaveLength(2)
    const keptAfter = body.lines.find((l: { id: string }) => l.id === kept.id)
    expect(keptAfter).toMatchObject({ qty: 3, unitPriceCents: first.priceCents })
    const added = body.lines.find((l: { menuItemId: string }) => l.menuItemId === third.id)
    expect(added).toMatchObject({ qty: 1, unitPriceCents: 7700, isGift: false })
    expect(body.totalCents).toBe(first.priceCents * 3 + 7700)
    const row = await prisma.orderLine.findUniqueOrThrow({ where: { id: added.id } })
    expect(row.addedByCashier).toBe(true)
  })

  it('applies gifts, the staff discount from the event and a note, with totals from computeTotals()', async () => {
    const order = await waiterOrder()
    const [a, b] = order.lines
    const response = await edit(order.id, {
      version: order.version,
      lines: [{ lineId: a.id, qty: a.qty, isGift: false }, { lineId: b.id, qty: b.qty, isGift: true }],
      staffDiscount: true,
      note: 'no sugar',
    })
    expect(response.status).toBe(200)
    const body = await response.json()
    const subtotal = a.unitPriceCents * a.qty + b.unitPriceCents * b.qty
    const gift = b.unitPriceCents * b.qty
    const discount = Math.round((30 * (subtotal - gift)) / 100)
    expect(body).toMatchObject({ subtotalCents: subtotal, giftCents: gift, discountCents: discount, totalCents: subtotal - gift - discount, staffDiscount: true, note: 'no sugar' })
  })

  it('refuses a stale version with 409 and the fresh order', async () => {
    const order = await waiterOrder()
    const lines = order.lines.map((l: { id: string; qty: number }) => ({ lineId: l.id, qty: l.qty, isGift: false }))
    expect((await edit(order.id, { version: order.version, lines, note: 'first' })).status).toBe(200)
    const response = await edit(order.id, { version: order.version, lines, note: 'second' })
    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.order.note).toBe('first')
    expect(body.order.version).toBe(order.version + 1)
  })

  it('refuses to edit a paid order (409)', async () => {
    const order = await waiterOrder()
    const paid = await (await pay(request(`/api/till/orders/${order.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: order.version }), idParams(order.id))).json()
    const response = await edit(order.id, { version: paid.version, lines: [{ lineId: order.lines[0].id, qty: 9, isGift: false }] })
    expect(response.status).toBe(409)
  })

  it("returns 404 for another business's order", async () => {
    const order = await waiterOrder()
    const response = await edit(order.id, { version: order.version, lines: [{ lineId: order.lines[0].id, qty: 1, isGift: false }] }, 'morabba3-9', 'ahmed')
    expect(response.status).toBe(404)
  })

  it("refuses another business's drink, an unknown line and an empty order (400)", async () => {
    const order = await waiterOrder()
    const [foreign] = await items('morabba3-9')
    for (const lines of [[{ menuItemId: foreign.id, qty: 1, isGift: false }], [{ lineId: 'nope', qty: 1, isGift: false }], []]) {
      expect((await edit(order.id, { version: order.version, lines })).status).toBe(400)
    }
  })

  it('works for a customer order too', async () => {
    const [first] = await items()
    const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const order = await prisma.order.create({
      data: {
        accountId: account.id, eventId: event.id, token: crypto.randomUUID(), code: `CH-E${Date.now().toString(36).slice(-4).toUpperCase()}`,
        idempotencyKey: crypto.randomUUID(), subtotalCents: first.priceCents, totalCents: first.priceCents,
        lines: { create: [{ menuItemId: first.id, nameSnapshot: first.name, unitPriceCents: first.priceCents, qty: 1 }] },
      },
      include: { lines: true },
    })
    createdOrderIds.push(order.id)
    const response = await edit(order.id, { version: order.version, lines: [{ lineId: order.lines[0].id, qty: 4, isGift: false }] })
    expect(response.status).toBe(200)
    expect((await response.json()).totalCents).toBe(first.priceCents * 4)
  })

  it('asks for a reprint when an already-printed order is edited', async () => {
    const order = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    await markPrinted(request(`/api/till/orders/${order.id}/printed`, omar, { slug: 'choco' }), idParams(order.id))
    const response = await edit(order.id, { version: order.version, lines: [{ lineId: order.lines[0].id, qty: 5, isGift: false }] })
    expect(response.status).toBe(200)
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } })
    expect(row.reprintReason).toBe('Edited')
  })
})

describe('pay recomputes totals (C5)', () => {
  it('charges the total recomputed from the lines, not a stale stored total', async () => {
    const order = await waiterOrder()
    await prisma.order.update({ where: { id: order.id }, data: { totalCents: 1, subtotalCents: 1 } })
    const response = await pay(request(`/api/till/orders/${order.id}/pay`, await cookieFor('choco', 'omar'), { slug: 'choco', version: order.version }), idParams(order.id))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.totalCents).toBe(order.totalCents)
    expect(body.subtotalCents).toBe(order.subtotalCents)
  })
})

describe('print claims survive a lost answer (C8)', () => {
  it('answers print:true again to the same claim key, and print:false to any other', async () => {
    const order = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const claim = async (claimKey?: string) =>
      (await (await markPrinted(request(`/api/till/orders/${order.id}/printed`, omar, { slug: 'choco', ...(claimKey ? { claimKey } : {}) }), idParams(order.id))).json()).print
    expect(await claim('key-1')).toBe(true)
    expect(await claim('key-1')).toBe(true)
    expect(await claim('key-2')).toBe(false)
    expect(await claim()).toBe(false)
  })

  it('does the same for a reprint job', async () => {
    const order = await waiterOrder()
    const omar = await cookieFor('choco', 'omar')
    const claim = async (claimKey: string) =>
      (await (await markPrinted(request(`/api/till/orders/${order.id}/printed`, omar, { slug: 'choco', claimKey }), idParams(order.id))).json()).print
    expect(await claim('first')).toBe(true)
    await edit(order.id, { version: order.version, lines: [{ lineId: order.lines[0].id, qty: 7, isGift: false }] })
    expect(await claim('reprint')).toBe(true)
    expect(await claim('reprint')).toBe(true)
    expect(await claim('other')).toBe(false)
  })
})

describe('gifts by quantity (C7)', () => {
  it('a counter order can have 2 paid lattes and 1 gift latte', async () => {
    const [first] = await items()
    const response = await createStaffOrder(
      request('/api/staff/orders', await cookieFor('choco', 'omar'), {
        slug: 'choco', idempotencyKey: crypto.randomUUID(), staffDiscount: false,
        lines: [{ menuItemId: first.id, qty: 2, isGift: false }, { menuItemId: first.id, qty: 1, isGift: true }],
      })
    )
    expect(response.status).toBe(201)
    const order = await response.json()
    createdOrderIds.push(order.id)
    expect(order.subtotalCents).toBe(first.priceCents * 3)
    expect(order.giftCents).toBe(first.priceCents)
    expect(order.totalCents).toBe(first.priceCents * 2)
  })

  it('editing splits 1 of 2 into a gift, at the price the order was taken at', async () => {
    const order = await waiterOrder() // 2 x first, 1 x second
    const [first] = await items()
    const twoLine = order.lines.find((l: { qty: number }) => l.qty === 2)
    const oneLine = order.lines.find((l: { qty: number }) => l.qty === 1)
    const oldPrice = twoLine.unitPriceCents
    // The menu price changes after the order was taken: the gift copy must keep the old price.
    restorePrices.push({ id: first.id, priceCents: first.priceCents })
    await prisma.menuItem.update({ where: { id: first.id }, data: { priceCents: first.priceCents + 1000 } })

    const response = await edit(order.id, {
      version: order.version,
      lines: [
        { lineId: twoLine.id, qty: 1, isGift: false },
        { copyOf: twoLine.id, qty: 1, isGift: true },
        { lineId: oneLine.id, qty: 1, isGift: false },
      ],
    })
    expect(response.status).toBe(200)
    const edited = await response.json()
    const giftLine = edited.lines.find((l: { isGift: boolean }) => l.isGift)
    expect(giftLine).toMatchObject({ qty: 1, unitPriceCents: oldPrice, nameSnapshot: twoLine.nameSnapshot })
    expect(edited.giftCents).toBe(oldPrice)
    expect(edited.totalCents).toBe(oldPrice + oneLine.unitPriceCents)
  })

  it('refuses a copy of a line that is not on this order', async () => {
    const order = await waiterOrder()
    const other = await waiterOrder()
    const response = await edit(order.id, { version: order.version, lines: [{ copyOf: other.lines[0].id, qty: 1, isGift: true }] })
    expect(response.status).toBe(400)
  })
})
