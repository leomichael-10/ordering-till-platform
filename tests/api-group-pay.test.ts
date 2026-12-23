import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { POST as createStaffOrder } from '../src/app/api/staff/orders/route'
import { POST as payWaiter } from '../src/app/api/till/waiters/[waiterId]/pay/route'
import { PATCH as editOrder } from '../src/app/api/till/orders/[id]/route'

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

function request(url: string, cookie: string, body: unknown, method = 'POST') {
  return new Request(`http://localhost${url}`, { method, headers: { 'Content-Type': 'application/json', cookie: `session=${cookie}` }, body: JSON.stringify(body) })
}

type Order = { id: string; version: number; totalCents: number; lines: { id: string; qty: number }[] }

async function waiterOrder(): Promise<Order> {
  const item = await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' }, available: true, archived: false } })
  const response = await createStaffOrder(
    request('/api/staff/orders', await cookieFor('choco', 'sara'), { slug: 'choco', idempotencyKey: crypto.randomUUID(), lines: [{ menuItemId: item.id, qty: 1 }], staffDiscount: false })
  )
  const body = await response.json()
  createdOrderIds.push(body.id)
  return body
}

async function saraId() {
  return (await prisma.user.findFirstOrThrow({ where: { username: 'sara', account: { slug: 'choco' } } })).id
}

async function pay(orders: Order[], expectedTotalCents: number) {
  const waiterId = await saraId()
  return payWaiter(
    request(`/api/till/waiters/${waiterId}/pay`, await cookieFor('choco', 'omar'), {
      slug: 'choco', orders: orders.map((o) => ({ id: o.id, version: o.version })), expectedTotalCents,
    }),
    { params: Promise.resolve({ waiterId }) }
  )
}

async function statuses(orders: Order[]) {
  return Promise.all(orders.map(async (o) => (await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status))
}

describe('group payment with the shown total and versions (fix 2)', () => {
  it('pays exactly the selected orders when their versions and the total match', async () => {
    const a = await waiterOrder()
    const b = await waiterOrder()
    const c = await waiterOrder()
    const response = await pay([a, b], a.totalCents + b.totalCents)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.totalCents).toBe(a.totalCents + b.totalCents)
    expect(await statuses([a, b, c])).toEqual(['PAID', 'PAID', 'PLACED'])
  })

  it('saves nothing when one order changed since it was shown, and returns the new total', async () => {
    const a = await waiterOrder()
    const b = await waiterOrder()
    await editOrder(
      request(`/api/till/orders/${b.id}`, await cookieFor('choco', 'omar'), { slug: 'choco', version: b.version, lines: [{ lineId: b.lines[0].id, qty: 3, isGift: false }] }, 'PATCH'),
      { params: Promise.resolve({ id: b.id }) }
    )
    const response = await pay([a, b], a.totalCents + b.totalCents)
    expect(response.status).toBe(409)
    const body = await response.json()
    const fresh = body.orders.filter((o: Order) => o.id === a.id || o.id === b.id)
    expect(fresh).toHaveLength(2)
    expect(body.totalCents).toBeGreaterThanOrEqual(a.totalCents + b.totalCents * 3)
    expect(await statuses([a, b])).toEqual(['PLACED', 'PLACED'])
  })

  it('saves nothing when the shown total differs', async () => {
    const a = await waiterOrder()
    const response = await pay([a], a.totalCents + 100)
    expect(response.status).toBe(409)
    expect(await statuses([a])).toEqual(['PLACED'])
  })

  it('saves nothing when one of the orders was already paid', async () => {
    const a = await waiterOrder()
    const b = await waiterOrder()
    expect((await pay([b], b.totalCents)).status).toBe(200)
    const response = await pay([a, b], a.totalCents + b.totalCents)
    expect(response.status).toBe(409)
    expect(await statuses([a])).toEqual(['PLACED'])
  })
})
