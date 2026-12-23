import 'dotenv/config'
import { expect, test } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${randomUUID()}` })
})

test('signup shows the real address and clears the link with the name (E5)', async ({ page, baseURL }) => {
  await page.goto('/signup')
  const host = new URL(baseURL!).host
  await expect(page.getByTestId('site-prefix')).toHaveText(`${host}/`)
  const name = page.getByLabel('Business name')
  const link = page.locator('input').nth(1)
  await name.fill('Choco Bar')
  await expect(link).toHaveValue('choco-bar')
  await name.fill('')
  await expect(link).toHaveValue('')
  await name.fill('مربع')
  await expect(page.getByText('Your name has no English letters')).toBeVisible()
  await expect(page.getByText(/At least 8 characters.*no reset by email yet/)).toBeVisible()
})

test('signup says the link is taken on a 409 and checks 8 characters first (E5)', async ({ page }) => {
  await page.goto('/signup')
  await page.getByLabel('Business name').fill('Choco')
  await page.getByLabel('Owner username').fill('owner-e2e')
  await page.getByLabel('Password').fill('short')
  await page.getByLabel('Invite code').fill(process.env.INVITE_CODE!)
  await page.getByRole('button', { name: 'Create business' }).click()
  await expect(page.locator('p[role="alert"]')).toHaveText('Use at least 8 characters.')
  await page.getByLabel('Password').fill('long-enough-pass')
  await page.getByRole('button', { name: 'Create business' }).click()
  await expect(page.locator('p[role="alert"]')).toHaveText('That link is taken. Choose another one.')
})
