import { test } from '@playwright/test'
import path from 'node:path'
import { mkdirSync } from 'node:fs'
import { CASHIER, db, expect, signIn, userId } from './helpers'
import { SCREENSHOT_DIR } from './config'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
})

test.afterAll(async () => {
  await db.$disconnect()
})

type Printed = { text: string; html: string; scrollWidth: number; clientWidth: number; areaWidth: number }

test('a 15-line order with Arabic names prints on 80 mm paper (C9)', async ({ browser }) => {
  const account = await db.account.findUniqueOrThrow({ where: { slug: 'choco' } })
  const event = await db.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
  const item = await db.menuItem.findFirstOrThrow({ where: { accountId: account.id } })
  const names = Array.from({ length: 15 }, (_, i) => (i % 2 ? `قهوة تركي مضبوط بالهيل والقرفة رقم ${i + 1}` : `Extra large caramel macchiato with oat milk ${i + 1}`))
  const code = `CH-P${crypto.randomUUID().slice(0, 3).toUpperCase()}`
  const order = await db.order.create({
    data: {
      accountId: account.id, eventId: event.id, token: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(), code,
      createdById: await userId('sara'), note: 'بدون سكر — no sugar please', subtotalCents: 15 * 4500, giftCents: 4500, totalCents: 14 * 4500,
      lines: { create: names.map((name, i) => ({ menuItemId: item.id, nameSnapshot: name, unitPriceCents: 4500, qty: 1, isGift: i === 3 })) },
    },
  })

  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${crypto.randomUUID()}` })
  const laptop = await context.newPage()
  await laptop.addInitScript(() => {
    const printed: Printed[] = []
    ;(window as unknown as { __printed: Printed[] }).__printed = printed
    window.print = () => {
      const ticket = document.querySelector<HTMLElement>('[data-testid="print-ticket"]')
      const area = document.getElementById('print-area')
      if (!ticket || !area) return
      printed.push({ text: ticket.innerText, html: area.innerHTML, scrollWidth: ticket.scrollWidth, clientWidth: ticket.clientWidth, areaWidth: area.getBoundingClientRect().width })
    }
  })
  await signIn(laptop, CASHIER)
  await laptop.getByRole('button', { name: 'Printing on this laptop: off' }).click()
  await laptop.emulateMedia({ media: 'print' })

  await expect.poll(async () => (await laptop.evaluate(() => (window as unknown as { __printed: Printed[] }).__printed)).some((p) => p.text.includes(code)), { timeout: 30_000 }).toBe(true)
  const printed = (await laptop.evaluate(() => (window as unknown as { __printed: Printed[] }).__printed)).find((p) => p.text.includes(code))!

  expect(printed.areaWidth).toBeGreaterThan(270) // 74 mm
  expect(printed.areaWidth).toBeLessThan(290)
  expect(printed.scrollWidth).toBeLessThanOrEqual(printed.clientWidth + 1) // nothing runs off the paper
  expect(printed.text).toContain('NOT PAID')
  expect(printed.text).toContain('Waiter: Sara')
  expect(printed.text).toContain('(GIFT)')
  expect(printed.text).toContain('بدون سكر')
  for (const name of names) expect(printed.text).toContain(name)
  expect(printed.text).toContain('Gifts −45.00 EGP')
  expect(printed.text.match(/45\.00 EGP/g)?.length).toBe(15) // 14 paid line prices + the gifts line
  expect(printed.text).toContain('630.00 EGP')

  // A picture of the ticket as printed, for a person to check.
  mkdirSync(SCREENSHOT_DIR, { recursive: true })
  const preview = await context.newPage()
  await preview.setContent(`<div id="t" style="width:74mm;background:#fff">${printed.html}</div>`)
  await preview.locator('#t').screenshot({ path: path.join(SCREENSHOT_DIR, 'c9-ticket-80mm-15-lines-arabic.png') })
  await context.close()
  await db.order.delete({ where: { id: order.id } })
})
