import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { GET as getGift, POST as claimGift } from '../src/app/api/orders/[token]/gift/route'
import { POST as linkGift } from '../src/app/api/orders/[token]/gift-link/route'
import { GET as tillGift, POST as giveGift } from '../src/app/api/till/gifts/route'
import { PATCH as editOrder } from '../src/app/api/till/orders/[id]/route'
import { prisma } from '../src/lib/prisma'
import { linesWithGift } from '../src/lib/gifts'
import { createSessionToken } from '../src/lib/session'

const orderIds: string[] = []
const itemIds: string[] = []
const cookies: Record<string, string> = {}
let tripleId = ''
let wingsId = ''

async function account(slug: string) {
  return prisma.account.findUniqueOrThrow({ where: { slug } })
}

async function makeOrder(slug: string, data: Record<string, unknown> = {}, items: { menuItemId?: string; name: string; qty?: number }[] = [{ name: 'Thing' }]) {
  const { id: accountId } = await account(slug)
  const event = await prisma.event.findFirstOrThrow({ where: { accountId, isCurrent: true } })
  const order = await prisma.order.create({
    data: {
      accountId, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), code: `GT-${crypto.randomUUID().slice(0, 6)}`,
      totalCents: 20_000, subtotalCents: 20_000,
      lines: { create: items.map((i) => ({ menuItemId: i.menuItemId ?? null, nameSnapshot: i.name, unitPriceCents: 20_000, qty: i.qty ?? 1 })) },
      ...data,
    },
    include: { lines: true },
  })
  orderIds.push(order.id)
  return order
}
const handedOver = { status: 'PAID' as const, paidAt: new Date(), collectedAt: new Date() }

const params = (token: string) => ({ params: Promise.resolve({ token }) })
const post = (body: unknown, cookie?: string) =>
  new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': crypto.randomUUID(), ...(cookie ? { cookie } : {}) } })
const claim = (token: string, body: unknown = { name: 'Ali', phone: '01012345678' }) => claimGift(post(body), params(token))
const link = (token: string, claims: string[]) => linkGift(post({ claims }), params(token))
const lookup = (slug: string, query: string) => tillGift(new Request(`http://localhost/x?slug=${slug}&${query}`, { headers: { cookie: cookies[slug] } }))
const give = (slug: string, body: Record<string, unknown>) => giveGift(post({ slug, ...body }, cookies[slug]))

/** An order at Choco that earned a gift, already claimed. */
async function earned() {
  const order = await makeOrder('choco', handedOver)
  const view = await (await claim(order.token)).json()
  return { order, claim: view.claim as { token: string; code: string }, id: (await prisma.giftClaim.findUniqueOrThrow({ where: { orderId: order.id } })).id }
}

beforeAll(async () => {
  for (const [slug, username] of [['choco', 'omar'], ['morabba3-9', 'ahmed']]) {
    const { id: accountId } = await account(slug)
    const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId, username } } })
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: false } })
    cookies[slug] = `session=${await createSessionToken({ userId: user.id, accountId, role: 'CASHIER', mustChangePassword: false })}`
  }
  const { id: accountId } = await account('morabba3-9')
  const make = async (name: string, priceCents: number) => {
    const item = await prisma.menuItem.create({ data: { accountId, name, priceCents, category: 'Test' } })
    itemIds.push(item.id)
    return item.id
  }
  tripleId = await make('برجر سماش - تربل', 20_000)
  wingsId = await make('أجنحة دجاج - 3 قطع', 7_000)
})

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } })
  await prisma.menuItem.deleteMany({ where: { id: { in: itemIds } } })
  await prisma.user.updateMany({ where: { username: { in: ['omar', 'ahmed'] } }, data: { mustChangePassword: true } })
})

describe('claiming a gift', () => {
  it('gives one code for a paid, handed-over order above 100 EGP, however often it is sent', async () => {
    const order = await makeOrder('choco', handedOver)
    expect((await (await getGift(new Request('http://localhost/x'), params(order.token))).json()).state).toBe('ready')
    const [a, b] = await Promise.all([claim(order.token), claim(order.token)])
    const [first, second] = [await a.json(), await b.json()]
    expect(first.state).toBe('claimed')
    expect(second.claim.code).toBe(first.claim.code)
    // The other businesses only, never the one that earned it.
    expect(first.claim.gifts.map((g: { slug: string }) => g.slug)).toEqual(['morabba3-9'])
    expect(await prisma.giftClaim.findMany({ where: { orderId: order.id } })).toMatchObject([{ name: 'Ali', phone: '+201012345678' }])
  })

  it('never shows the name or phone number to whoever holds the ticket link', async () => {
    const { order } = await earned()
    const text = await (await getGift(new Request('http://localhost/x'), params(order.token))).text()
    expect(text).not.toContain('Ali')
    expect(text).not.toContain('1012345678')
  })

  it('refuses orders that did not earn it, and bad details', async () => {
    for (const data of [{ ...handedOver, totalCents: 10_000 }, { status: 'PAID', paidAt: new Date() }, {}, { ...handedOver, status: 'CANCELLED' }]) {
      expect((await claim((await makeOrder('choco', data)).token)).status).toBe(409)
    }
    const order = await makeOrder('choco', handedOver)
    expect((await claim(order.token, { name: ' ', phone: '01012345678' })).status).toBe(400)
    expect((await claim(order.token, { name: 'Ali', phone: '123' })).status).toBe(400)
    expect((await claim('no-such-token')).status).toBe(404)
  })
})

describe('the cashier sees the gift on the new order', () => {
  it('links it, adds the free wings to a triple, and works only once', async () => {
    const { claim: held, id } = await earned()
    const order = await makeOrder('morabba3-9', {}, [{ menuItemId: tripleId, name: 'برجر سماش - تربل' }])
    expect(await (await link(order.token, [held.token])).json()).toEqual({ linked: true })

    const { gift } = await (await lookup('morabba3-9', `orderId=${order.id}`)).json()
    expect(gift).toMatchObject({ claimId: id, customerName: 'Ali', conditionMet: true, menuItemId: wingsId, usedAt: null })

    const both = await Promise.all([give('morabba3-9', { claimId: id, orderId: order.id }), give('morabba3-9', { claimId: id, orderId: order.id })])
    expect(both.map((r) => r.status).sort()).toEqual([201, 409])

    // The till then edits the order through the normal edit route: the total does not change.
    const edited = await editOrder(
      new Request('http://localhost/x', {
        method: 'PATCH', headers: { cookie: cookies['morabba3-9'] },
        body: JSON.stringify({ slug: 'morabba3-9', version: order.version, lines: linesWithGift(order.lines, wingsId) }),
      }),
      { params: Promise.resolve({ id: order.id }) }
    )
    expect(edited.status).toBe(200)
    expect(await edited.json()).toMatchObject({ totalCents: 20_000, giftCents: 7_000 })

    const next = await makeOrder('morabba3-9', {}, [{ menuItemId: tripleId, name: 'برجر سماش - تربل' }])
    expect(await (await link(next.token, [held.token])).json()).toEqual({ linked: false })
  })

  it('is refused while the order does not have what it needs, and is not used up', async () => {
    const { claim: held, id } = await earned()
    const order = await makeOrder('morabba3-9', {}, [{ name: 'برجر سماش - دبل' }])
    await link(order.token, [held.token])
    expect((await (await lookup('morabba3-9', `orderId=${order.id}`)).json()).gift.conditionMet).toBe(false)
    expect((await give('morabba3-9', { claimId: id, orderId: order.id })).status).toBe(409)
    expect(await prisma.giftRedemption.count({ where: { claimId: id } })).toBe(0)
  })

  it('does not link to the business that earned it, a paid order, or two open orders at once', async () => {
    const { claim: held } = await earned()
    expect(await (await link((await makeOrder('choco')).token, [held.token])).json()).toEqual({ linked: false })
    expect(await (await link((await makeOrder('morabba3-9', { status: 'PAID' })).token, [held.token])).json()).toEqual({ linked: false })
    expect(await (await link((await makeOrder('morabba3-9')).token, [held.token])).json()).toEqual({ linked: true })
    expect(await (await link((await makeOrder('morabba3-9')).token, [held.token])).json()).toEqual({ linked: false })
  })

  it('shows nothing on an order without a gift', async () => {
    expect(await (await lookup('morabba3-9', `orderId=${(await makeOrder('morabba3-9')).id}`)).json()).toEqual({ gift: null })
  })
})

describe('giving a gift by its code', () => {
  it('works once, in any letter case, with or without G-', async () => {
    const { claim: held, id } = await earned()
    for (const typed of [held.code, held.code.toLowerCase(), held.code.slice(2)]) {
      expect((await (await lookup('morabba3-9', `code=${typed}`)).json()).gift.claimId).toBe(id)
    }
    expect((await give('morabba3-9', { claimId: id })).status).toBe(201)
    expect((await give('morabba3-9', { claimId: id })).status).toBe(409)
    expect((await (await lookup('morabba3-9', `code=${held.code}`)).json()).gift.usedAt).not.toBeNull()
  })

  it('is refused where it was earned, after a void, and when signed out', async () => {
    const { order, claim: held, id } = await earned()
    expect((await lookup('choco', `code=${held.code}`)).status).toBe(404)
    expect((await give('choco', { claimId: id })).status).toBe(404)
    await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } })
    expect((await lookup('morabba3-9', `code=${held.code}`)).status).toBe(404)
    expect((await give('morabba3-9', { claimId: id })).status).toBe(404)
    expect((await tillGift(new Request(`http://localhost/x?slug=morabba3-9&code=${held.code}`))).status).toBe(401)
    expect((await tillGift(new Request(`http://localhost/x?slug=morabba3-9&code=${held.code}`, { headers: { cookie: cookies.choco } }))).status).toBe(404)
  })
})
