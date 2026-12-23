import { expect, type BrowserContext, type Page } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { E2E_DATABASE_URL } from './config'

export const db = new PrismaClient({ datasources: { db: { url: E2E_DATABASE_URL } } })

export const WAITER = { slug: 'choco', username: 'sara', password: () => process.env.SEED_CHOCO_WAITER_PASSWORD ?? '' }
export const CASHIER = { slug: 'choco', username: 'omar', password: () => process.env.SEED_CHOCO_CASHIER_PASSWORD ?? '' }

export async function signIn(page: Page, who: { slug: string; username: string; password: () => string }) {
  await page.goto(`/${who.slug}/staff`)
  await page.getByLabel('Username').fill(who.username)
  await page.getByLabel('Password').fill(who.password())
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(new RegExp(`/${who.slug}/(waiter|till)`))
}

/** Waits until the service worker controls the page, so a reload works with no network. */
export async function waitForServiceWorker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
    }
  })
}

/** Opens the page once online so the app shell (and its scripts) are cached, then reloads under the worker. */
export async function primeOffline(page: Page) {
  await waitForServiceWorker(page)
  await page.reload()
  await page.waitForLoadState('networkidle')
}

export async function userId(username: string, slug = 'choco') {
  const account = await db.account.findUniqueOrThrow({ where: { slug } })
  return (await db.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })).id
}

/** The ids of a staff member's orders right now, so a test counts only what it made. */
export async function existingOrderIds(createdById: string): Promise<string[]> {
  return (await db.order.findMany({ where: { createdById }, select: { id: true } })).map((o) => o.id)
}

export async function newOrdersBy(createdById: string, before: string[]) {
  return db.order.findMany({ where: { createdById, id: { notIn: before } }, include: { lines: true } })
}

/** Taps the first drink on the order pad and sends it. */
export async function sendOneDrink(page: Page) {
  await page.getByRole('button', { name: /EGP$/ }).first().click()
  await page.getByRole('button', { name: /^Send order/ }).click()
}

export async function queuedOrderCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('casheir-offline')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const database = open.result
          if (!database.objectStoreNames.contains('pendingOrders')) return resolve(0)
          const request = database.transaction('pendingOrders').objectStore('pendingOrders').count()
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        }
      })
  )
}

export async function goOnline(context: BrowserContext, page: Page) {
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
}

export { expect }
