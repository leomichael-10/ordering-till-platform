import { describe, it, expect, afterAll } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { POST as signIn } from '../src/app/api/b/[slug]/session/route'
import { GET as tillOrders } from '../src/app/api/till/orders/route'
import { POST as pay } from '../src/app/api/till/orders/[id]/pay/route'
import { LIST_POLL_MS, PRINT_POLL_MS, MAX_SYNC_DELAY_MS } from '../src/lib/tillPolling'

const createdOrderIds: string[] = []
let restoreMustChange: string | null = null

afterAll(async () => {
  await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } })
  if (restoreMustChange) await prisma.user.update({ where: { id: restoreMustChange }, data: { mustChangePassword: true } })
})

async function signInAs(device: string) {
  const response = await signIn(
    new Request('http://localhost/api/b/choco/session', {
      method: 'POST',
      body: JSON.stringify({ username: 'omar', password: process.env.SEED_CHOCO_CASHIER_PASSWORD }),
      headers: { 'x-forwarded-for': `c1-${device}-${crypto.randomUUID()}` },
    }),
    { params: Promise.resolve({ slug: 'choco' }) }
  )
  expect(response.status).toBe(200)
  const token = (response.headers.get('set-cookie') ?? '').match(/session=([^;]+)/)?.[1]
  expect(token).toBeTruthy()
  return `session=${token}`
}

async function listsWith(cookie: string) {
  const response = await tillOrders(new Request('http://localhost/api/till/orders?slug=choco', { headers: { cookie } }))
  expect(response.status).toBe(200)
  return (await response.json()) as { toPay: { id: string }[]; toHandOver: { id: string }[] }
}

describe('one cashier on a phone and a laptop at once (C1)', () => {
  it('keeps both sign-ins working, and a payment on the phone shows on the laptop', async () => {
    const account = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username: 'omar' } } })
    if (omar.mustChangePassword) {
      await prisma.user.update({ where: { id: omar.id }, data: { mustChangePassword: false } })
      restoreMustChange = omar.id
    }
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const item = await prisma.menuItem.findFirstOrThrow({ where: { accountId: account.id } })
    const order = await prisma.order.create({
      data: {
        accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
        code: `CH-C${crypto.randomUUID().slice(0, 5).toUpperCase()}`, totalCents: item.priceCents, subtotalCents: item.priceCents,
        lines: { create: [{ menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: item.priceCents, qty: 1 }] },
      },
    })
    createdOrderIds.push(order.id)

    const phone = await signInAs('phone')
    const laptop = await signInAs('laptop')

    expect((await listsWith(laptop)).toPay.map((o) => o.id)).toContain(order.id)

    const paid = await pay(
      new Request(`http://localhost/api/till/orders/${order.id}/pay`, {
        method: 'POST', headers: { cookie: phone }, body: JSON.stringify({ slug: 'choco', version: order.version }),
      }),
      { params: Promise.resolve({ id: order.id }) }
    )
    expect(paid.status).toBe(200)

    // The laptop's sign-in still works after the phone signed in and acted, and its next poll sees the payment.
    const after = await listsWith(laptop)
    expect(after.toPay.map((o) => o.id)).not.toContain(order.id)
    expect(after.toHandOver.map((o) => o.id)).toContain(order.id)
  })

  it('polls often enough that a change shows on the other device within 5 seconds', () => {
    expect(MAX_SYNC_DELAY_MS).toBe(5000)
    // One poll interval plus a slow answer must still fit in 5 seconds.
    expect(LIST_POLL_MS + 2000).toBeLessThanOrEqual(MAX_SYNC_DELAY_MS)
    expect(PRINT_POLL_MS + 2000).toBeLessThanOrEqual(MAX_SYNC_DELAY_MS)
  })
})
