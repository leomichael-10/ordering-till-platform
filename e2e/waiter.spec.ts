import { test } from '@playwright/test'
import { WAITER, db, existingOrderIds, expect, newOrdersBy, signIn, userId } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

test('waiter: two-column grid, tap to add, sticky total and one Send button, bottom tabs, 2 taps per order (F4)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await signIn(page, WAITER)
  const drinks = page.getByRole('button', { name: /^Add .*EGP$/ })
  await expect(drinks.first()).toBeVisible()

  // Two columns: the first two drinks sit side by side.
  const [a, b] = [(await drinks.nth(0).boundingBox())!, (await drinks.nth(1).boundingBox())!]
  expect(Math.abs(a.y - b.y)).toBeLessThan(2)
  expect(b.x).toBeGreaterThan(a.x + a.width - 1)

  // Bottom tabs, pinned to the bottom of the screen.
  const tabs = page.getByRole('tablist', { name: 'Waiter screens' })
  await expect(tabs.getByRole('tab')).toHaveText(['＋New order', '☰My orders'])
  const tabsBox = (await tabs.boundingBox())!
  expect(tabsBox.y + tabsBox.height).toBeGreaterThan(844 - 2)

  // Tap 1: add a drink. The total shows in the sticky bar right away.
  await drinks.first().click()
  const send = page.getByRole('button', { name: /^Send order · / })
  await expect(send).toBeVisible()
  await expect(page.getByRole('button', { name: /^Send order/ })).toHaveCount(1)

  // The bar stays in reach above the tabs while the menu scrolls.
  await page.mouse.wheel(0, 3000)
  const sendBox = (await send.boundingBox())!
  expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(tabsBox.y + 1)
  expect(sendBox.y).toBeGreaterThan(844 / 2)

  // Tap 2: send. The pad is ready for the next table with no further tap.
  await send.click()
  await expect(page.getByRole('status').filter({ hasText: /^Sent / })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tap drinks to add them' })).toBeVisible()
  await expect.poll(async () => (await newOrdersBy(sara, before)).length).toBe(1)

  await tabs.getByRole('tab', { name: /My orders/ }).click()
  await expect(page.getByText('Sent · owed').first()).toBeVisible()
})
