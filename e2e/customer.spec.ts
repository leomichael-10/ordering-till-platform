import { test } from '@playwright/test'
import { db, expect } from './helpers'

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
  await expect(page.getByText(`${(first.priceCents / 100).toFixed(2)} EGP`).first()).toBeVisible()
  try {
    await db.menuItem.update({ where: { id: first.id }, data: { priceCents: 9900 } })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.getByText('99.00 EGP').first()).toBeVisible()
  } finally {
    await db.menuItem.update({ where: { id: first.id }, data: { priceCents: first.priceCents } })
  }
})
