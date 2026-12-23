import { describe, it, expect, afterAll } from 'vitest'
import { GET, POST } from '../src/app/api/admin/menu/route'
import { PATCH, DELETE } from '../src/app/api/admin/menu/[id]/route'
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

describe('GET /api/admin/menu', () => {
  it("excludes archived items and the other account's items", async () => {
    const { account, cookie } = await ownerCookie('choco')
    const other = await ownerCookie('morabba3-9')

    const archived = await prisma.menuItem.create({
      data: { accountId: account.id, name: 'Archived Test Item', priceCents: 100, archived: true },
    })
    try {
      const response = await GET(withCookie(`http://localhost/api/admin/menu?slug=choco`, cookie))
      expect(response.status).toBe(200)
      const items = await response.json()
      expect(items.some((i: { id: string }) => i.id === archived.id)).toBe(false)
      expect(items.some((i: { accountId: string }) => i.accountId === other.account.id)).toBe(false)
    } finally {
      await prisma.menuItem.delete({ where: { id: archived.id } })
    }
  })

  it('returns 403 when a cashier calls it', async () => {
    const { cookie } = await cashierCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/menu?slug=choco', cookie))
    expect(response.status).toBe(403)
  })

  it("returns 404 when the slug doesn't match the signed-in account", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/menu?slug=morabba3-9', cookie))
    expect(response.status).toBe(404)
  })
})

describe('POST /api/admin/menu', () => {
  it('rejects a negative priceCents', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/menu', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', name: 'Bad Item', priceCents: -100 }),
      })
    )
    expect(response.status).toBe(400)
  })

  it('rejects a non-integer priceCents', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/menu', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', name: 'Bad Item', priceCents: 450.5 }),
      })
    )
    expect(response.status).toBe(400)
  })

  it("creates an item scoped to the signed-in owner's account", async () => {
    const { account, cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/menu', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', name: 'Test Mocha', priceCents: 5000 }),
      })
    )
    expect(response.status).toBe(201)
    const created = await response.json()
    try {
      expect(created.accountId).toBe(account.id)
      expect(created.archived).toBe(false)
    } finally {
      await prisma.menuItem.delete({ where: { id: created.id } })
    }
  })
})

describe('PATCH /api/admin/menu/[id]', () => {
  it('rejects a negative priceCents', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const item = await prisma.menuItem.create({
      data: { accountId: account.id, name: 'Patch Validation Item', priceCents: 100 },
    })
    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/menu/${item.id}`, cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', priceCents: -100 }),
        }),
        { params: Promise.resolve({ id: item.id }) }
      )
      expect(response.status).toBe(400)
      const unchanged = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } })
      expect(unchanged.priceCents).toBe(100)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it('rejects a non-integer priceCents', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const item = await prisma.menuItem.create({
      data: { accountId: account.id, name: 'Patch Validation Item 2', priceCents: 100 },
    })
    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/menu/${item.id}`, cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', priceCents: 450.5 }),
        }),
        { params: Promise.resolve({ id: item.id }) }
      )
      expect(response.status).toBe(400)
      const unchanged = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } })
      expect(unchanged.priceCents).toBe(100)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it('returns 403 when a cashier calls it', async () => {
    const { account } = await ownerCookie('choco')
    const item = await prisma.menuItem.create({
      data: { accountId: account.id, name: 'Patch Validation Item 3', priceCents: 100 },
    })
    const { cookie } = await cashierCookie('choco')
    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/menu/${item.id}`, cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', priceCents: 999 }),
        }),
        { params: Promise.resolve({ id: item.id }) }
      )
      expect(response.status).toBe(403)
      const unchanged = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } })
      expect(unchanged.priceCents).toBe(100)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it("returns 404 for an item belonging to the other account", async () => {
    const { cookie } = await ownerCookie('choco')
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const theirItem = await prisma.menuItem.findFirstOrThrow({ where: { accountId: morabba3.id } })

    const response = await PATCH(
      withCookie(`http://localhost/api/admin/menu/${theirItem.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', priceCents: 1 }),
      }),
      { params: Promise.resolve({ id: theirItem.id }) }
    )
    expect(response.status).toBe(404)
    const unchanged = await prisma.menuItem.findUniqueOrThrow({ where: { id: theirItem.id } })
    expect(unchanged.priceCents).toBe(theirItem.priceCents)
  })
})

describe('DELETE /api/admin/menu/[id]', () => {
  it('archives (available:false, archived:true) an item with no order history, never hard-deleting it', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const item = await prisma.menuItem.create({
      data: { accountId: account.id, name: 'Disposable Item', priceCents: 100 },
    })

    try {
      const response = await DELETE(
        withCookie(`http://localhost/api/admin/menu/${item.id}?slug=choco`, cookie, { method: 'DELETE' }),
        { params: Promise.resolve({ id: item.id }) }
      )
      expect(response.status).toBe(204)
      const stillThere = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } })
      expect(stillThere.available).toBe(false)
      expect(stillThere.archived).toBe(true)
    } finally {
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })

  it('archives (available:false, archived:true) an item that has order lines', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const item = await prisma.menuItem.create({
      data: { accountId: account.id, name: 'Historical Item', priceCents: 100 },
    })
    const event = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const order = await prisma.order.create({
      data: {
        accountId: account.id,
        eventId: event.id,
        token: `test-token-${item.id}`,
        code: `TT-${item.id.slice(0, 4)}`,
        idempotencyKey: `test-idem-${item.id}`,
      },
    })
    const line = await prisma.orderLine.create({
      data: { orderId: order.id, menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: 100, qty: 1 },
    })

    try {
      const response = await DELETE(
        withCookie(`http://localhost/api/admin/menu/${item.id}?slug=choco`, cookie, { method: 'DELETE' }),
        { params: Promise.resolve({ id: item.id }) }
      )
      expect(response.status).toBe(204)
      const stillThere = await prisma.menuItem.findUniqueOrThrow({ where: { id: item.id } })
      expect(stillThere.available).toBe(false)
      expect(stillThere.archived).toBe(true)
    } finally {
      await prisma.orderLine.delete({ where: { id: line.id } })
      await prisma.order.delete({ where: { id: order.id } })
      await prisma.menuItem.delete({ where: { id: item.id } })
    }
  })
})
