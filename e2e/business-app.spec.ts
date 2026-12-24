import { test } from '@playwright/test'
import { CASHIER, db, expect, primeOffline, signIn } from './helpers'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

test('each business installs as its own app', async ({ page, request }) => {
  for (const slug of ['choco', 'morabba3-9']) {
    await page.goto(`/${slug}/staff`)
    // Chrome ignores a manifest link outside <head>.
    await expect(page.locator('head link[rel="manifest"]')).toHaveAttribute('href', `/${slug}/app-manifest`)
    const manifest = await (await request.get(`/${slug}/app-manifest`)).json()
    expect(manifest.start_url).toBe(`/${slug}/open`)
    const icon = await request.get(manifest.icons[0].src)
    expect(icon.headers()['content-type']).toBe('image/png')
  }
  expect((await request.get('/no-such-business/app-manifest')).status()).toBe(404)
})

test('the app opens on sign-in, then on the last screen, also with no connection', async ({ context, page }) => {
  await page.goto('/choco/open')
  await page.waitForURL(/\/choco\/staff/)

  await signIn(page, CASHIER)
  await page.goto('/choco/till/kitchen')
  await expect(page.getByRole('button', { name: /Turn sound on/ })).toBeVisible()
  await primeOffline(page)
  await page.goto('/choco/open')
  await page.waitForURL(/\/choco\/till\/kitchen/)

  // Signed in to Choco: another business's app asks for its own sign-in instead of a 404.
  await page.goto('/morabba3-9/open')
  await page.waitForURL(/\/morabba3-9\/staff/)

  await context.setOffline(true)
  await page.goto('/choco/open')
  await page.waitForURL(/\/choco\/till\/kitchen/)
  await expect(page.getByRole('button', { name: /Turn sound on/ })).toBeVisible()
  await context.setOffline(false)
})
