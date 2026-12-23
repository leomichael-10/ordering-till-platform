import { test } from '@playwright/test'
import { db, expect } from './helpers'
import { formatPrice } from '../src/lib/price'

test.afterAll(async () => {
  await db.$disconnect()
})

async function chocoItems() {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  return db.menuItem.findMany({ where: { accountId: account.id, archived: false }, orderBy: { sortOrder: 'asc' } })
}

test('minus and plus on each drink, and "Your current order" (E3)', async ({ page }) => {
  const [first] = await chocoItems()
  await page.goto('/choco')
  await expect(page.getByRole('heading', { name: 'Other' })).toHaveCount(0) // no categories in the seed
  await expect(page.getByRole('navigation', { name: 'Categories' })).toHaveCount(0)

  await page.getByRole('button', { name: `One more ${first.name}` }).click()
  await page.getByRole('button', { name: `One more ${first.name}` }).click()
  const current = page.getByRole('region', { name: 'Your current order' })
  await expect(current).toContainText(`2× ${first.name}`)
  await page.getByRole('button', { name: `One less ${first.name}` }).click()
  await expect(current).toContainText(`1× ${first.name}`)
  await page.getByRole('button', { name: `One less ${first.name}` }).click()
  await expect(current).toHaveCount(0)
})

test('category pills for 2 or more categories (E3)', async ({ page }) => {
  const items = await chocoItems()
  try {
    await db.menuItem.update({ where: { id: items[0].id }, data: { category: 'Hot' } })
    await db.menuItem.update({ where: { id: items[1].id }, data: { category: 'Cold' } })
    await page.goto('/choco')
    const pills = page.getByRole('navigation', { name: 'Categories' })
    await expect(pills.getByRole('link')).toHaveText(['Hot', 'Cold', 'Other'])
  } finally {
    await db.menuItem.updateMany({ where: { id: { in: [items[0].id, items[1].id] } }, data: { category: null } })
  }
})

test('the menu refreshes when the customer comes back to it (E3)', async ({ page }) => {
  const [first] = await chocoItems()
  await page.goto('/choco')
  await expect(page.getByText(formatPrice(first.priceCents, 'EGP')).first()).toBeVisible()
  try {
    await db.menuItem.update({ where: { id: first.id }, data: { priceCents: 9900 } })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('99 EGP').first()).toBeVisible()
  } finally {
    await db.menuItem.update({ where: { id: first.id }, data: { priceCents: first.priceCents } })
  }
})

test('the menu offers Try again when it fails to load (E4)', async ({ page }) => {
  let fail = true
  await page.route('**/api/b/choco/menu', (route) => (fail ? route.abort('connectionrefused') : route.continue()))
  await page.goto('/choco')
  await expect(page.locator('p[role="alert"]')).toContainText('Could not load the menu')
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('button', { name: /^One more / }).first()).toBeVisible()
})

test('the cart says clearly when ordering is closed, and keeps the cart (E4)', async ({ page }) => {
  const [first] = await chocoItems()
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const event = await db.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  await page.goto('/choco')
  await page.getByRole('button', { name: `One more ${first.name}` }).click()
  try {
    await db.event.update({ where: { id: event.id }, data: { orderingOpen: false } })
    await page.goto('/choco/cart')
    await expect(page.getByRole('alert').filter({ hasText: 'Ordering is closed right now' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Place order' })).toBeDisabled()
    await expect(page.getByText(first.name)).toBeVisible()
  } finally {
    await db.event.update({ where: { id: event.id }, data: { orderingOpen: true } })
  }
})

test('the cart names a drink that sold out after it was added (E4)', async ({ page }) => {
  const [first, second] = await chocoItems()
  await page.goto('/choco')
  await page.getByRole('button', { name: `One more ${first.name}` }).click()
  await page.getByRole('button', { name: `One more ${second.name}` }).click()
  try {
    await db.menuItem.update({ where: { id: second.id }, data: { available: false } })
    await page.goto('/choco/cart')
    await expect(page.getByRole('status')).toContainText(`${second.name} (sold out)`)
    await expect(page.getByText(first.name)).toBeVisible()
  } finally {
    await db.menuItem.update({ where: { id: second.id }, data: { available: true } })
  }
})
