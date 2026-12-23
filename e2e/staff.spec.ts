import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { db } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${randomUUID()}` })
})

test('the owner changes a person\'s role on the Staff screen (E6)', async ({ page }) => {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const omar = await db.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username: 'omar' } } })
  await page.goto('/choco/staff')
  await page.getByLabel('Username').fill('owner')
  await page.getByLabel('Password').fill(process.env.SEED_CHOCO_OWNER_PASSWORD ?? '')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/choco\/admin/)
  try {
    await page.goto('/choco/admin/staff')
    const select = page.getByLabel(`Role for ${omar.displayName}`)
    await expect(select).toHaveValue('CASHIER')
    await select.selectOption('WAITER')
    await expect(page.getByRole('status')).toContainText(`${omar.displayName} is now a waiter`)
    await expect.poll(async () => (await db.user.findUniqueOrThrow({ where: { id: omar.id } })).role).toBe('WAITER')
    await page.reload()
    await expect(page.getByLabel(`Role for ${omar.displayName}`)).toHaveValue('WAITER')
  } finally {
    await db.user.update({ where: { id: omar.id }, data: { role: 'CASHIER' } })
  }
})
