import { test, type Page } from '@playwright/test'
import { CASHIER, db, expect, signIn, userId } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

async function makeOrder(data: Record<string, unknown> = {}) {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const event = await db.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const item = await db.menuItem.findFirstOrThrow({ where: { accountId: account.id, available: true } })
  return db.order.create({
    data: {
      accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
      code: `CH-V${crypto.randomUUID().slice(0, 3).toUpperCase()}`, totalCents: item.priceCents, subtotalCents: item.priceCents,
      lines: { create: [{ menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: item.priceCents, qty: 1 }] },
      ...data,
    },
  })
}

async function find(page: Page, code: string) {
  await page.getByPlaceholder(/type the code/).fill(code)
  await page.getByRole('button', { name: 'Find' }).click()
  await expect(page.getByText(code).first()).toBeVisible()
}

test('voiding a paid order needs a reason, in a dialog away from the cash buttons (C10)', async ({ page }) => {
  const order = await makeOrder({ status: 'PAID', paidAt: new Date(), paidById: await userId('omar') })
  await signIn(page, CASHIER)
  await find(page, order.code)

  await page.getByRole('button', { name: 'Void this order…' }).click()
  const dialog = page.getByRole('dialog', { name: `Void ${order.code}?` })
  await expect(dialog).toBeVisible()
  const submit = dialog.getByRole('button', { name: 'Void order' })
  await expect(submit).toBeDisabled()
  await dialog.getByRole('textbox').fill('Wrong drink')
  await expect(submit).toBeEnabled()
  await submit.click()

  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('CANCELLED')
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).cancelReason).toBe('Wrong drink')
})

test('an unpaid order can be voided without a reason, and Keep the order changes nothing (C10)', async ({ page }) => {
  const order = await makeOrder()
  await signIn(page, CASHIER)
  await find(page, order.code)

  const cash = page.getByRole('button', { name: /^Cash taken · / }).first()
  const voidButton = page.getByRole('button', { name: 'Void this order…' })
  const [cashBox, voidBox] = [await cash.boundingBox(), await voidButton.boundingBox()]
  expect(voidBox!.y - (cashBox!.y + cashBox!.height)).toBeGreaterThanOrEqual(24)

  await voidButton.click()
  const dialog = page.getByRole('dialog', { name: `Void ${order.code}?` })
  await dialog.getByRole('button', { name: 'Keep the order' }).click()
  await expect(dialog).toBeHidden()
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PLACED')

  await voidButton.click()
  await expect(dialog.getByRole('button', { name: 'Void order' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Void order' }).click()
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('CANCELLED')
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).cancelReason).toBeNull()
})


test('cash received shows the change and is never sent (C11)', async ({ page }) => {
  const order = await makeOrder()
  await signIn(page, CASHIER)
  await find(page, order.code)

  const received = (order.totalCents + 5500) / 100
  await page.getByLabel('Cash received').fill(String(received))
  await expect(page.getByRole('status').filter({ hasText: 'Change' })).toHaveText('Change 55.00 EGP')

  const payRequest = page.waitForRequest((request) => request.url().includes(`/api/till/orders/${order.id}/pay`))
  await page.getByRole('button', { name: /^Cash taken · / }).first().click()
  const body = (await payRequest).postData() ?? ''
  expect(body).not.toContain(String(received))
  expect(Object.keys(JSON.parse(body)).sort()).toEqual(['expectedTotalCents', 'slug', 'tappedByUserId', 'version'])
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PAID')
})
