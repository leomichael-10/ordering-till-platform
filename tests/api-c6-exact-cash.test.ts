import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { computeTotals } from '../src/lib/totals'
import { GET as pricing } from '../src/app/api/staff/pricing/route'
import { POST as createStaffOrder } from '../src/app/api/staff/orders/route'
import { POST as pay } from '../src/app/api/till/orders/[id]/pay/route'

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

function request(url: string, cookie: string | undefined, body?: unknown) {
  return new Request(`http://localhost${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie: `session=${cookie}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const idParams = (id: string) => ({ params: Promise.resolve({ id }) })

async function chocoItem() {
  return prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' }, available: true, archived: false } })
}

async function currentPct() {
  const event = await prisma.event.findFirstOrThrow({ where: { account: { slug: 'choco' }, isCurrent: true } })
  return event.staffDiscountPct
}

async function order(username: string, body: Record<string, unknown>) {
  const response = await createStaffOrder(
    request('/api/staff/orders', await cookieFor('choco', username), { slug: 'choco', idempotencyKey: crypto.randomUUID(), ...body })
  )
  const json = await response.json()
  if (json.id) createdOrderIds.push(json.id)
  return { response, json }
}

describe('GET /api/staff/pricing (C6)', () => {
  it("gives signed-in staff the current event's discount percentage", async () => {
    const response = await pricing(request('/api/staff/pricing?slug=choco', await cookieFor('choco', 'sara')))
    expect(response.status).toBe(200)
    expect((await response.json()).staffDiscountPct).toBe(await currentPct())
  })

  it('refuses without a sign-in (401) and for another business (404)', async () => {
    expect((await pricing(request('/api/staff/pricing?slug=choco', undefined))).status).toBe(401)
    expect((await pricing(request('/api/staff/pricing?slug=morabba3-9', await cookieFor('choco', 'sara')))).status).toBe(404)
  })
})

describe('exact cash on new staff orders (C6)', () => {
  it('accepts an order whose shown total is the full discounted total', async () => {
    const item = await chocoItem()
    const expected = computeTotals([{ unitPriceCents: item.priceCents, qty: 2, isGift: false }], true, await currentPct()).totalCents
    const { response, json } = await order('omar', { lines: [{ menuItemId: item.id, qty: 2 }], staffDiscount: true, expectedTotalCents: expected })
    expect(response.status).toBe(201)
    expect(json.totalCents).toBe(expected)
  })

  it('saves nothing and returns the new total when the shown total differs', async () => {
    const item = await chocoItem()
    const idempotencyKey = crypto.randomUUID()
    const response = await createStaffOrder(
      request('/api/staff/orders', await cookieFor('choco', 'omar'), {
        slug: 'choco', idempotencyKey, lines: [{ menuItemId: item.id, qty: 2 }], staffDiscount: false, expectedTotalCents: item.priceCents,
      })
    )
    expect(response.status).toBe(409)
    expect((await response.json()).totalCents).toBe(item.priceCents * 2)
    expect(await prisma.order.count({ where: { idempotencyKey } })).toBe(0)
  })
})

describe('exact cash when paying (C6)', () => {
  it('refuses to take cash when the shown total differs, and leaves the order unpaid', async () => {
    const item = await chocoItem()
    const { json: placed } = await order('sara', { lines: [{ menuItemId: item.id, qty: 1 }], staffDiscount: false })
    const omar = await cookieFor('choco', 'omar')
    const wrong = await pay(request(`/api/till/orders/${placed.id}/pay`, omar, { slug: 'choco', version: placed.version, expectedTotalCents: placed.totalCents + 100 }), idParams(placed.id))
    expect(wrong.status).toBe(409)
    expect((await wrong.json()).order.totalCents).toBe(placed.totalCents)
    expect((await prisma.order.findUniqueOrThrow({ where: { id: placed.id } })).status).toBe('PLACED')

    const right = await pay(request(`/api/till/orders/${placed.id}/pay`, omar, { slug: 'choco', version: placed.version, expectedTotalCents: placed.totalCents }), idParams(placed.id))
    expect(right.status).toBe(200)
  })
})
