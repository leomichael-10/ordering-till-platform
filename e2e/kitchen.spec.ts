import { test } from '@playwright/test'
import { CASHIER, db, expect, signIn, userId } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

async function makeOrder(data: Record<string, unknown>) {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const event = await db.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const item = await db.menuItem.findFirstOrThrow({ where: { accountId: account.id, available: true } })
  return db.order.create({
    data: {
      accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
      code: `CH-K${crypto.randomUUID().slice(0, 3).toUpperCase()}`, totalCents: item.priceCents, subtotalCents: item.priceCents,
      lines: { create: [{ menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: item.priceCents, qty: 2 }] },
      ...data,
    },
  })
}

const collectedAt = async (id: string) => (await db.order.findUniqueOrThrow({ where: { id } })).collectedAt

test('the kitchen sees paid and waiter orders, not unpaid customer orders, and can hand over and undo', async ({ page }) => {
  const paid = await makeOrder({ status: 'PAID', paidAt: new Date(), paidById: await userId('omar') })
  const unpaid = await makeOrder({})
  await signIn(page, CASHIER)
  await page.goto('/choco/till/kitchen')

  const card = (code: string) => page.getByTestId('kitchen-order').filter({ hasText: code })
  await expect(card(paid.code)).toBeVisible()
  await expect(card(unpaid.code)).toHaveCount(0)

  // Arrives while the screen is already open, without a reload.
  const waiter = await makeOrder({ createdById: await userId('sara') })
  await expect(card(waiter.code)).toBeVisible()

  await card(paid.code).getByRole('button', { name: /Hand over/ }).click()
  await expect(card(paid.code)).toHaveCount(0)
  expect(await collectedAt(paid.id)).not.toBeNull()

  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(card(paid.code)).toBeVisible()
  expect(await collectedAt(paid.id)).toBeNull()
})
