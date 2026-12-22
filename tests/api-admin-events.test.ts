import { describe, it, expect, afterAll } from 'vitest'
import { GET, POST } from '../src/app/api/admin/events/route'
import { PATCH } from '../src/app/api/admin/events/[id]/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

const resetMustChangePassword: string[] = []

afterAll(async () => {
  for (const userId of resetMustChangePassword) {
    await prisma.user.update({ where: { id: userId }, data: { mustChangePassword: true } })
  }
})

async function ownerCookie(slug: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const owner = await prisma.user.findFirstOrThrow({ where: { accountId: account.id, role: 'OWNER' } })
  const cookie = await createSessionToken({
    userId: owner.id,
    accountId: account.id,
    role: 'OWNER',
    mustChangePassword: false,
  })
  return { account, owner, cookie }
}

// The seeded cashier starts with mustChangePassword: true (the demo onboarding flow).
// These tests are about role rejection, not that gate, so the database is brought in
// line with the token below (which simulates an already-signed-in cashier) and restored
// by the afterAll above.
async function cashierCookie(slug: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const cashier = await prisma.user.findFirstOrThrow({ where: { accountId: account.id, role: 'CASHIER' } })
  if (cashier.mustChangePassword) {
    await prisma.user.update({ where: { id: cashier.id }, data: { mustChangePassword: false } })
    resetMustChangePassword.push(cashier.id)
  }
  const cookie = await createSessionToken({
    userId: cashier.id,
    accountId: account.id,
    role: 'CASHIER',
    mustChangePassword: false,
  })
  return { account, cashier, cookie }
}

function withCookie(url: string, cookie: string, init?: RequestInit) {
  return new Request(url, { ...init, headers: { ...init?.headers, cookie: `session=${cookie}` } })
}

describe('GET /api/admin/events', () => {
  it("returns only the signed-in account's events", async () => {
    const { account, cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/events?slug=choco', cookie))
    expect(response.status).toBe(200)
    const events = await response.json()
    expect(events.every((e: { accountId: string }) => e.accountId === account.id)).toBe(true)
  })

  it('returns 403 when a cashier calls it', async () => {
    const { cookie } = await cashierCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/events?slug=choco', cookie))
    expect(response.status).toBe(403)
  })

  it("returns 404 when the slug doesn't match the signed-in account", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/events?slug=morabba3-9', cookie))
    expect(response.status).toBe(404)
  })
})

describe('POST /api/admin/events', () => {
  it('creates a new current event and un-currents the previous one', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const previousCurrent = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })

    const response = await POST(
      withCookie('http://localhost/api/admin/events', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', name: 'Test Winter Party' }),
      })
    )
    expect(response.status).toBe(201)
    const created = await response.json()
    try {
      expect(created.isCurrent).toBe(true)
      const previousAfter = await prisma.event.findUniqueOrThrow({ where: { id: previousCurrent.id } })
      expect(previousAfter.isCurrent).toBe(false)
    } finally {
      await prisma.event.delete({ where: { id: created.id } })
      await prisma.event.update({ where: { id: previousCurrent.id }, data: { isCurrent: true } })
    }
  })
})

describe('PATCH /api/admin/events/[id]', () => {
  it("setting isCurrent:true on one event un-currents the account's other current event", async () => {
    const { account, cookie } = await ownerCookie('choco')
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const otherEvent = await prisma.event.create({
      data: { accountId: account.id, name: 'Test Other Event', staffDiscountPct: 30, isCurrent: false },
    })

    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/events/${otherEvent.id}`, cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', isCurrent: true }),
        }),
        { params: Promise.resolve({ id: otherEvent.id }) }
      )
      expect(response.status).toBe(200)
      const currentAfter = await prisma.event.findUniqueOrThrow({ where: { id: currentEvent.id } })
      expect(currentAfter.isCurrent).toBe(false)
    } finally {
      await prisma.event.delete({ where: { id: otherEvent.id } })
      await prisma.event.update({ where: { id: currentEvent.id }, data: { isCurrent: true } })
    }
  })

  it('rejects unsetting isCurrent on the account\'s only current event', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })

    const response = await PATCH(
      withCookie(`http://localhost/api/admin/events/${currentEvent.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', isCurrent: false }),
      }),
      { params: Promise.resolve({ id: currentEvent.id }) }
    )
    expect(response.status).toBe(400)
    const unchanged = await prisma.event.findUniqueOrThrow({ where: { id: currentEvent.id } })
    expect(unchanged.isCurrent).toBe(true)
  })

  it('rejects staffDiscountPct outside 0-100', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })

    const tooHigh = await PATCH(
      withCookie(`http://localhost/api/admin/events/${currentEvent.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', staffDiscountPct: 150 }),
      }),
      { params: Promise.resolve({ id: currentEvent.id }) }
    )
    expect(tooHigh.status).toBe(400)

    const negative = await PATCH(
      withCookie(`http://localhost/api/admin/events/${currentEvent.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', staffDiscountPct: -5 }),
      }),
      { params: Promise.resolve({ id: currentEvent.id }) }
    )
    expect(negative.status).toBe(400)
  })

  it('returns 403 when a cashier calls it', async () => {
    const { account } = await ownerCookie('choco')
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const { cookie } = await cashierCookie('choco')
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/events/${currentEvent.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', orderingOpen: false }),
      }),
      { params: Promise.resolve({ id: currentEvent.id }) }
    )
    expect(response.status).toBe(403)
    const unchanged = await prisma.event.findUniqueOrThrow({ where: { id: currentEvent.id } })
    expect(unchanged.orderingOpen).toBe(currentEvent.orderingOpen)
  })

  it("returns 404 for an event belonging to the other account", async () => {
    const { cookie } = await ownerCookie('choco')
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const theirEvent = await prisma.event.findFirstOrThrow({ where: { accountId: morabba3.id } })

    const response = await PATCH(
      withCookie(`http://localhost/api/admin/events/${theirEvent.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', orderingOpen: false }),
      }),
      { params: Promise.resolve({ id: theirEvent.id }) }
    )
    expect(response.status).toBe(404)
    const unchanged = await prisma.event.findUniqueOrThrow({ where: { id: theirEvent.id } })
    expect(unchanged.orderingOpen).toBe(theirEvent.orderingOpen)
  })
})
