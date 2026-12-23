import { test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { db, expect } from './helpers'
import { formatPrice } from '../src/lib/price'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${randomUUID()}` })
})

async function choco() {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const items = await db.menuItem.findMany({ where: { accountId: account.id, archived: false, available: true }, orderBy: { sortOrder: 'asc' } })
  return { account, items }
}

const bg = (locator: import('@playwright/test').Locator) => locator.evaluate((el) => getComputedStyle(el).backgroundColor)
const fg = (locator: import('@playwright/test').Locator) => locator.evaluate((el) => getComputedStyle(el).color)

test('the owner picks an accent colour in Settings; the menu, cart and ticket use it with readable text (F2)', async ({ page }) => {
  const { account, items } = await choco()
  await page.goto('/choco/staff')
  await page.getByLabel('Username').fill('owner')
  await page.getByLabel('Password').fill(process.env.SEED_CHOCO_OWNER_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/choco\/admin/)
  try {
    await page.goto('/choco/admin/settings')
    await page.getByLabel('Accent colour').fill('#fde047') // light yellow: needs dark text
    await expect.poll(() => bg(page.getByTestId('accent-preview'))).toBe('rgb(253, 224, 71)')
    expect(await fg(page.getByTestId('accent-preview'))).toBe('rgb(0, 0, 0)')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect.poll(async () => (await db.account.findUniqueOrThrow({ where: { id: account.id } })).accentColor).toBe('#fde047')

    await page.goto('/choco')
    const header = page.locator('header').first()
    expect(await bg(header)).toBe('rgb(253, 224, 71)')
    expect(await fg(header)).toBe('rgb(0, 0, 0)')
    await page.getByRole('button', { name: `One more ${items[0].name}` }).click()
    expect(await bg(page.getByTestId('cart-bar'))).toBe('rgb(253, 224, 71)')

    await page.getByTestId('cart-bar').click()
    const place = page.getByRole('button', { name: /^Place order/ })
    expect(await bg(place)).toBe('rgb(253, 224, 71)')
    expect(await fg(place)).toBe('rgb(0, 0, 0)')
    await place.click()
    await page.waitForURL(/\/o\//)
    expect(await bg(page.locator('header').first())).toBe('rgb(253, 224, 71)')
  } finally {
    await db.account.update({ where: { id: account.id }, data: { accentColor: null } })
  }
})

test('customer: header, drink cards, sticky cart bar, fixed Place order, ticket steps (F3)', async ({ page }) => {
  const { items } = await choco()
  const [a, b] = items
  await page.goto('/choco')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.getByRole('button', { name: `One more ${a.name}` }).click()
  await page.getByRole('button', { name: `One more ${a.name}` }).click()
  await page.getByRole('button', { name: `One more ${b.name}` }).click()
  const bar = page.getByTestId('cart-bar')
  await expect(bar).toContainText(`3 items · ${formatPrice(a.priceCents * 2 + b.priceCents, 'EGP')}`)

  // The cart bar stays at the bottom of the screen while the menu scrolls.
  await page.mouse.wheel(0, 2000)
  const viewport = page.viewportSize()!
  const barBox = (await bar.boundingBox())!
  expect(barBox.y + barBox.height).toBeGreaterThan(viewport.height - 40)
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(viewport.height)

  await bar.click()
  await page.waitForURL(/\/cart$/)
  const plus = page.getByRole('button', { name: `One more ${a.name}` })
  expect((await plus.boundingBox())!.height).toBeGreaterThanOrEqual(48)
  const place = page.getByRole('button', { name: /^Place order/ })
  const placeBox = (await place.boundingBox())!
  expect(placeBox.y + placeBox.height).toBeGreaterThan(viewport.height - 40)
  await expect(place).toContainText(formatPrice(a.priceCents * 2 + b.priceCents, 'EGP'))
  await place.click()
  await page.waitForURL(/\/o\//)

  const progress = page.getByRole('list', { name: 'Order progress' })
  await expect(progress.getByRole('listitem')).toHaveText(['✓ Ordered (done)', 'Paid (next)', 'Collected'])
  const token = page.url().split('/o/')[1]
  const order = await db.order.findUniqueOrThrow({ where: { token } })
  try {
    await db.order.update({ where: { id: order.id }, data: { status: 'PAID', paidAt: new Date(), version: { increment: 1 } } })
    await expect(progress.getByRole('listitem')).toHaveText(['✓ Ordered (done)', '✓ Paid (done)', 'Collected (next)'], { timeout: 15000 })
    await db.order.update({ where: { id: order.id }, data: { collectedAt: new Date(), version: { increment: 1 } } })
    await expect(progress.getByRole('listitem')).toHaveText(['✓ Ordered (done)', '✓ Paid (done)', '✓ Collected (done)'], { timeout: 15000 })
  } finally {
    await db.order.update({ where: { id: order.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } } })
  }
})
