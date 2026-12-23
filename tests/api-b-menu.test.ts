import { describe, it, expect } from 'vitest'
import { GET } from '../src/app/api/b/[slug]/menu/route'
import { prisma } from '../src/lib/prisma'

function menuRequest(slug: string) {
  return GET(new Request(`http://localhost/api/b/${slug}/menu`), { params: Promise.resolve({ slug }) })
}

describe('GET /api/b/[slug]/menu', () => {
  it('returns 404 for an unknown slug', async () => {
    const response = await menuRequest('no-such-business')
    expect(response.status).toBe(404)
  })

  it("returns only the named account's items, including an unavailable one, excluding archived", async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const soldOut = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Sold Out Item', priceCents: 100, available: false } })
    const archived = await prisma.menuItem.create({ data: { accountId: choco.id, name: 'Archived Item', priceCents: 100, archived: true } })
    try {
      const response = await menuRequest('choco')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.items.every((i: { id: string }) => i.id !== morabba3.id)).toBe(true)
      const soldOutInResponse = body.items.find((i: { id: string }) => i.id === soldOut.id)
      expect(soldOutInResponse?.available).toBe(false)
      expect(body.items.some((i: { id: string }) => i.id === archived.id)).toBe(false)
    } finally {
      await prisma.menuItem.delete({ where: { id: soldOut.id } })
      await prisma.menuItem.delete({ where: { id: archived.id } })
    }
  })

  it('treats having no current event as ordering closed, with no items', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: false } })
    try {
      const response = await menuRequest('choco')
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body.orderingOpen).toBe(false)
      expect(body.items).toEqual([])
      expect(body.eventId).toBeNull()
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: true } })
    }
  })

  it('exposes the current event id, so a device taking an order offline can keep it on the order later (B5)', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const response = await menuRequest('choco')
    const body = await response.json()
    expect(body.eventId).toBe(currentEvent.id)
  })

  it('reflects orderingOpen from the current event', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: false } })
    try {
      const response = await menuRequest('choco')
      const body = await response.json()
      expect(body.orderingOpen).toBe(false)
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { orderingOpen: true } })
    }
  })

  it('exposes the account code prefix and the current event\'s staff-discount percentage, so a counter order can be printed on the device before the server confirms it (B8)', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    const originalPct = currentEvent.staffDiscountPct
    await prisma.event.update({ where: { id: currentEvent.id }, data: { staffDiscountPct: 15 } })
    try {
      const response = await menuRequest('choco')
      const body = await response.json()
      expect(body.codePrefix).toBe(choco.codePrefix)
      expect(body.staffDiscountPct).toBe(15)
    } finally {
      // Restore whatever this event actually had, not a hardcoded 0 — a hardcoded value here
      // once left the shared dev database's staffDiscountPct corrupted for every later test
      // and run that assumed the seed fixture's 30%, until the next reseed fixed it by luck.
      await prisma.event.update({ where: { id: currentEvent.id }, data: { staffDiscountPct: originalPct } })
    }
  })

  it('falls back to 0 for staffDiscountPct with no current event', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: choco.id, isCurrent: true } })
    await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: false } })
    try {
      const response = await menuRequest('choco')
      const body = await response.json()
      expect(body.staffDiscountPct).toBe(0)
      expect(body.codePrefix).toBe(choco.codePrefix)
    } finally {
      await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: true } })
    }
  })

  it("never returns the other account's items", async () => {
    const response = await menuRequest('morabba3-9')
    const body = await response.json()
    const chocoItem = await prisma.menuItem.findFirstOrThrow({ where: { account: { slug: 'choco' } } })
    expect(body.items.some((i: { id: string }) => i.id === chocoItem.id)).toBe(false)
  })
})
