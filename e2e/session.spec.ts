import { test } from '@playwright/test'
import { WAITER, db, existingOrderIds, expect, newOrdersBy, queuedOrderCount, signIn, userId } from './helpers'
import { formatPrice } from '../src/lib/price'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

test('the menu refreshes within 30 seconds, keeps the cart and names a drink that sold out (C12)', async ({ page }) => {
  test.setTimeout(150_000)
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const [keep, soldOut] = await db.menuItem.findMany({ where: { accountId: account.id, available: true, archived: false }, orderBy: { sortOrder: 'asc' }, take: 2 })
  await signIn(page, WAITER)
  await page.getByRole('button', { name: new RegExp(`^Add ${escape(keep.name)},`) }).click()
  await page.getByRole('button', { name: new RegExp(`^Add ${escape(soldOut.name)},`) }).click()
  await expect(page.getByRole('button', { name: /^Send order/ })).toContainText(formatPrice(keep.priceCents + soldOut.priceCents, 'EGP'))

  try {
    await db.menuItem.update({ where: { id: soldOut.id }, data: { available: false } })
    await expect(page.getByRole('status').filter({ hasText: 'No longer available' })).toContainText(soldOut.name, { timeout: 40_000 })
    // The rest of the cart is still there.
    await expect(page.getByRole('button', { name: /^Send order/ })).toContainText(formatPrice(keep.priceCents, 'EGP'))
  } finally {
    await db.menuItem.update({ where: { id: soldOut.id }, data: { available: true } })
  }
})

test('a 401 leads to sign-in and the order is kept and sent after signing in (C12)', async ({ context, page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await signIn(page, WAITER)
  await page.getByRole('button', { name: /EGP$/ }).first().click()

  await context.clearCookies() // the session ends while the waiter is taking the order
  await page.getByRole('button', { name: /^Send order/ }).click()
  await page.waitForURL(/\/choco\/staff\?next=%2Fchoco%2Fwaiter/)
  expect(await queuedOrderCount(page)).toBe(1)
  expect(await newOrdersBy(sara, before)).toHaveLength(0)

  await page.getByLabel('Username').fill(WAITER.username)
  await page.getByLabel('Password').fill(WAITER.password())
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/choco\/waiter$/)
  await expect.poll(async () => (await newOrdersBy(sara, before)).length, { timeout: 60_000 }).toBe(1)
  await expect.poll(() => queuedOrderCount(page), { timeout: 30_000 }).toBe(0)
})
