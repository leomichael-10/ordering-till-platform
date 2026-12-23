import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': `e2e-${randomUUID()}` })
})

/** Visible buttons smaller than 48px either way, and inputs under 16px text. */
async function tapTargetProblems(page: Page) {
  return page.evaluate(() => {
    const problems: string[] = []
    for (const el of Array.from(document.querySelectorAll('button, select, a[role="button"]'))) {
      const box = el.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      if (box.height < 47.5 || box.width < 47.5) problems.push(`${el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}" ${box.width}x${box.height}`)
    }
    for (const el of Array.from(document.querySelectorAll('input:not([type=checkbox]):not([type=radio]), select, textarea'))) {
      const size = parseFloat(getComputedStyle(el).fontSize)
      if ((el as HTMLElement).offsetParent && size < 16) problems.push(`${el.tagName} font ${size}px`)
    }
    return problems
  })
}

test('one self-hosted font for English and Arabic, 48px taps, 16px inputs (F1)', async ({ page }) => {
  const fontRequests: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'font') fontRequests.push(request.url())
  })
  await page.goto('/choco')
  await expect(page.getByRole('button', { name: /^One more / }).first()).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const family = await page.evaluate(() => getComputedStyle(document.body).fontFamily)
  expect(family).toMatch(/Cairo/i)
  // The Arabic part of the font loads on first use; ask for it, then both parts must be ready.
  const loaded = await page.evaluate(async (first) => {
    await document.fonts.load(`16px ${first}`, 'مرحبا Hello')
    return document.fonts.check(`16px ${first}`, 'مرحبا Hello')
  }, family.split(',')[0].trim())
  expect(loaded).toBe(true)
  expect(fontRequests.length).toBeGreaterThanOrEqual(2)
  for (const url of fontRequests) expect(new URL(url).origin).toBe(new URL(page.url()).origin)
  expect(await tapTargetProblems(page)).toEqual([])

  await page.goto('/signup')
  expect(await tapTargetProblems(page)).toEqual([])
})
