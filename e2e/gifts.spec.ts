import { test } from '@playwright/test'
import { CASHIER, db, expect, signIn, userId } from './helpers'

const AHMED = { slug: 'morabba3-9', username: 'ahmed', password: () => process.env.SEED_MORABBA3_CASHIER_PASSWORD ?? '' }

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

async function collectedOrder() {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const event = await db.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  return db.order.create({
    data: {
      accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
      code: `CH-G${crypto.randomUUID().slice(0, 3).toUpperCase()}`, totalCents: 15_000, subtotalCents: 15_000,
      status: 'PAID', paidAt: new Date(), paidById: await userId('omar'), collectedAt: new Date(),
      lines: { create: [{ nameSnapshot: 'Latte', unitPriceCents: 15_000, qty: 1 }] },
    },
  })
}

async function addItem(name: string, priceCents: number) {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
  const existing = await db.menuItem.findFirst({ where: { accountId: account.id, name, archived: false } })
  return existing ?? db.menuItem.create({ data: { accountId: account.id, name, priceCents, category: 'برجر' } })
}

test('a finished order at one business gives free wings with a triple at another', async ({ page, browser }) => {
  await addItem('برجر سماش - تربل', 20_000)
  await addItem('أجنحة دجاج - 3 قطع', 7_000)
  const first = await collectedOrder()

  // The customer leaves a name and number on the ticket.
  await page.goto(`/o/${first.token}`)
  await page.getByLabel(/Name/).fill('علي')
  await page.getByLabel(/Phone/).fill('0912 345 678')
  await page.getByRole('button', { name: /Get my gift/ }).click()
  await expect(page.getByText(/^G-/)).toBeVisible()

  // Then orders a triple at the other business from the same phone, the normal way.
  await page.goto('/morabba3-9')
  await page.getByRole('button', { name: 'One more برجر سماش - تربل' }).click()
  await page.getByRole('link', { name: /cart/i }).or(page.getByRole('button', { name: /cart/i })).first().click()
  await page.getByRole('button', { name: /place order/i }).click()
  await page.waitForURL(/\/o\//)
  await expect(page.getByText('هديتك على الطلب ده: 3 أجنحة مجاناً')).toBeVisible()
  const token = page.url().split('/o/')[1]
  const second = await db.order.findUniqueOrThrow({ where: { token } })

  // The cashier opens that order and adds the gift with one tap.
  const till = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': `e2e-${crypto.randomUUID()}` } })
  const cashier = await till.newPage()
  await db.user.updateMany({ where: { username: 'ahmed' }, data: { mustChangePassword: false } })
  await signIn(cashier, AHMED)
  await cashier.getByPlaceholder(/type the code/).fill(second.code)
  await cashier.getByRole('button', { name: 'Find' }).click()
  const gift = cashier.getByRole('region', { name: 'Gift' })
  await expect(gift).toContainText('علي')
  await gift.getByRole('button', { name: /Add gift/ }).click()
  await expect(gift).toContainText('Gift given')
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: second.id } })).giftCents).toBe(7_000)
  expect((await db.order.findUniqueOrThrow({ where: { id: second.id } })).totalCents).toBe(20_000)

  // And can still take the cash.
  await cashier.getByRole('button', { name: /^Cash taken · 200 EGP/ }).first().click()
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('PAID')

  // The same code is refused afterwards; the till's own Find opens the Gifts page.
  const claim = await db.giftClaim.findUniqueOrThrow({ where: { orderId: first.id } })
  await cashier.getByPlaceholder(/type the code/).fill(claim.code)
  await cashier.getByRole('button', { name: 'Find' }).click()
  await cashier.waitForURL(/\/till\/gifts/)
  await expect(cashier.getByText(/Already given/)).toBeVisible()
  await till.close()
})

test('a ticket under 100 EGP and an ordinary till order show nothing about gifts', async ({ page }) => {
  const order = await collectedOrder()
  await db.order.update({ where: { id: order.id }, data: { totalCents: 10_000 } })
  await page.goto(`/o/${order.token}`)
  await expect(page.getByText(order.code)).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('🎁')).toHaveCount(0)

  await signIn(page, CASHIER)
  await page.getByPlaceholder(/type the code/).fill(order.code)
  await page.getByRole('button', { name: 'Find' }).click()
  await expect(page.getByText(/Already handed over/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Gift' })).toHaveCount(0)
})
