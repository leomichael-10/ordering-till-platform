import { test } from '@playwright/test'
import {
  CASHIER, WAITER, db, existingOrderIds, expect, goOnline, newOrdersBy, primeOffline, queuedOrderCount, sendOneDrink, signIn, userId,
} from './helpers'

// B12: the offline cases in a real browser (Chromium, phone-sized), against a fresh local database.

// Each test is a different device: its own address, so the sign-in rate limit (5 a minute per
// address) is never hit by the suite itself.
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

async function openWaiter(page: import('@playwright/test').Page) {
  await signIn(page, WAITER)
  await expect(page.getByRole('button', { name: /EGP$/ }).first()).toBeVisible()
  await primeOffline(page)
  await expect(page.getByRole('button', { name: /EGP$/ }).first()).toBeVisible()
}

test('5 waiter orders offline survive closing the app and arrive exactly once', async ({ context, page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await openWaiter(page)

  await context.setOffline(true)
  for (let i = 0; i < 5; i++) {
    await sendOneDrink(page)
    await expect(page.locator('p[role="alert"]')).toContainText('saved on this phone')
  }
  expect(await queuedOrderCount(page)).toBe(5)

  // Close the app and open it again, still with no connection: it opens from the cache.
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto('/choco/waiter')
  await expect(reopened.getByRole('button', { name: /EGP$/ }).first()).toBeVisible()
  expect(await queuedOrderCount(reopened)).toBe(5)
  expect(await newOrdersBy(sara, before)).toHaveLength(0)

  await goOnline(context, reopened)
  await expect.poll(async () => (await newOrdersBy(sara, before)).length, { timeout: 60_000 }).toBe(5)
  await expect.poll(() => queuedOrderCount(reopened), { timeout: 30_000 }).toBe(0)
  await reopened.waitForTimeout(4000)
  expect(await newOrdersBy(sara, before)).toHaveLength(5)
})

test('the connection drops after the server saved the order: still exactly one order', async ({ page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await openWaiter(page)

  let dropped = false
  await page.route('**/api/staff/orders', async (route) => {
    if (dropped || route.request().method() !== 'POST') return route.continue()
    dropped = true
    await route.fetch() // The server receives and saves it...
    await route.abort('connectionreset') // ...but the answer never reaches the phone.
  })
  await sendOneDrink(page)
  await expect(page.locator('p[role="alert"]')).toContainText('saved on this phone')

  await expect.poll(() => queuedOrderCount(page), { timeout: 60_000 }).toBe(0)
  const orders = await newOrdersBy(sara, before)
  expect(orders).toHaveLength(1)
})

test('the login expires while orders wait: they stay queued and send after signing in again', async ({ context, page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await openWaiter(page)

  await context.setOffline(true)
  await sendOneDrink(page)
  await expect(page.locator('p[role="alert"]')).toContainText('saved on this phone')

  await context.clearCookies() // The session is gone, as if it expired.
  await goOnline(context, page)
  await page.waitForTimeout(5000)
  expect(await queuedOrderCount(page)).toBe(1)
  expect(await newOrdersBy(sara, before)).toHaveLength(0)

  await signIn(page, WAITER)
  await expect.poll(async () => (await newOrdersBy(sara, before)).length, { timeout: 60_000 }).toBe(1)
  await expect.poll(() => queuedOrderCount(page), { timeout: 30_000 }).toBe(0)
})

test('a cashier payment made offline with an expired login is kept and sent after signing in', async ({ context, page }) => {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const event = await db.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const item = await db.menuItem.findFirstOrThrow({ where: { accountId: account.id, available: true } })
  const code = `CH-E${crypto.randomUUID().slice(0, 3).toUpperCase()}`
  const order = await db.order.create({
    data: {
      accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), code,
      totalCents: item.priceCents, subtotalCents: item.priceCents,
      lines: { create: [{ menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: item.priceCents, qty: 1 }] },
    },
  })

  await signIn(page, CASHIER)
  await primeOffline(page)
  await page.getByPlaceholder(/type the code/).fill(code)
  await page.getByRole('button', { name: 'Find' }).click()
  const pay = page.getByRole('button', { name: /^Cash taken · / }).first()
  await expect(pay).toBeVisible()

  await context.setOffline(true)
  await pay.click()
  await page.waitForTimeout(1000)
  await context.clearCookies()
  await goOnline(context, page)
  await page.waitForTimeout(5000)
  expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PLACED')

  await signIn(page, CASHIER)
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).status, { timeout: 60_000 }).toBe('PAID')
  const paid = await db.order.findUniqueOrThrow({ where: { id: order.id } })
  expect(paid.paidById).toBe(await userId('omar'))
  expect(paid.version).toBe(order.version + 1)
})

test('a new app version loads while orders wait: nothing is lost', async ({ context, page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await openWaiter(page)

  await context.setOffline(true)
  await sendOneDrink(page)
  await expect(page.locator('p[role="alert"]')).toContainText('saved on this phone')
  await sendOneDrink(page)
  await expect.poll(() => queuedOrderCount(page)).toBe(2)

  // Back online, but keep the orders from sending while a new service worker version installs.
  await page.route('**/api/staff/orders', (route) => route.abort('connectionrefused'))
  await context.setOffline(false)
  // A new worker version (new script URL) installs, activates, clears an old version's cache and
  // takes over the page, exactly as after a deploy.
  const swap = await page.evaluate(async () => {
    await (await caches.open('casheir-shell-v0-old')).put('/old', new Response('old'))
    const changed = new Promise<boolean>((resolve) => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(true), { once: true })
      setTimeout(() => resolve(false), 15_000)
    })
    await navigator.serviceWorker.register('/sw.js?version=e2e-2')
    const swapped = await changed
    return {
      swapped,
      script: navigator.serviceWorker.controller?.scriptURL ?? '',
    }
  })
  expect(swap.swapped).toBe(true)
  expect(swap.script).toContain('version=e2e-2')
  // The new version's activate step clears the old cache, and only that.
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).includes('casheir-shell-v0-old'))).toBe(false)
  await page.reload()
  await expect(page.getByRole('button', { name: /EGP$/ }).first()).toBeVisible()
  expect(await queuedOrderCount(page)).toBe(2)

  await page.unroute('**/api/staff/orders')
  await goOnline(context, page)
  await expect.poll(async () => (await newOrdersBy(sara, before)).length, { timeout: 60_000 }).toBe(2)
})

test('two tabs open: queued orders are sent once, not once per tab', async ({ context, page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)
  await openWaiter(page)
  const second = await context.newPage()
  await second.goto('/choco/waiter')
  await expect(second.getByRole('button', { name: /EGP$/ }).first()).toBeVisible()

  await context.setOffline(true)
  for (let i = 0; i < 3; i++) {
    await sendOneDrink(page)
    await expect(page.locator('p[role="alert"]')).toContainText('saved on this phone')
  }
  expect(await queuedOrderCount(second)).toBe(3)

  await context.setOffline(false)
  await Promise.all([goOnline(context, page), goOnline(context, second)])
  await expect.poll(async () => (await newOrdersBy(sara, before)).length, { timeout: 60_000 }).toBe(3)
  await page.waitForTimeout(5000)
  expect(await newOrdersBy(sara, before)).toHaveLength(3)
})

test('an order sent late from a waiter phone prints once, even with two printing laptops', async ({ browser, context, page }) => {
  const sara = await userId('sara')
  const before = await existingOrderIds(sara)

  // Two till laptops, both with printing on; window.print is counted per ticket code.
  const laptops = await Promise.all([0, 1].map(async (n) => {
    const laptopContext = await browser.newContext({ viewport: { width: 1366, height: 768 }, extraHTTPHeaders: { 'x-forwarded-for': `e2e-laptop-${n}-${crypto.randomUUID()}` } })
    const laptop = await laptopContext.newPage()
    await laptop.addInitScript(() => {
      const printed: string[] = []
      ;(window as unknown as { __printed: string[] }).__printed = printed
      window.print = () => { printed.push(document.getElementById('print-area')?.textContent ?? '') }
    })
    await signIn(laptop, CASHIER)
    await laptop.getByRole('button', { name: 'Printing on this laptop: off' }).click()
    await expect(laptop.getByRole('button', { name: 'Printing on this laptop: on' })).toBeVisible()
    return { laptopContext, laptop }
  }))

  await openWaiter(page)
  await context.setOffline(true)
  await sendOneDrink(page)
  await expect(page.locator('p[role="alert"]')).toContainText('saved on this phone')
  await goOnline(context, page)

  await expect.poll(async () => (await newOrdersBy(sara, before)).length, { timeout: 60_000 }).toBe(1)
  const [order] = await newOrdersBy(sara, before)
  await expect.poll(async () => (await db.order.findUniqueOrThrow({ where: { id: order.id } })).printedAt !== null, { timeout: 30_000 }).toBe(true)
  // Several more poll rounds on both laptops: still printed exactly once in total.
  await page.waitForTimeout(8000)
  const printedCodes = (await Promise.all(laptops.map(({ laptop }) => laptop.evaluate(() => (window as unknown as { __printed: string[] }).__printed))))
    .flat()
    .filter((text) => text.includes(order.code))
  expect(printedCodes).toHaveLength(1)
  await Promise.all(laptops.map(({ laptopContext }) => laptopContext.close()))
})
