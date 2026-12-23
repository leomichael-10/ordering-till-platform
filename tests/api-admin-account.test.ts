import { describe, it, expect, afterAll } from 'vitest'
import { GET, PATCH } from '../src/app/api/admin/account/route'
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

describe('GET /api/admin/account', () => {
  it("returns the signed-in owner's own account, never the other one", async () => {
    const { account, cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/account?slug=choco', cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.id).toBe(account.id)
    expect(body.slug).toBe('choco')
  })

  it('returns 403 when a cashier calls it', async () => {
    const { cookie } = await cashierCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/account?slug=choco', cookie))
    expect(response.status).toBe(403)
  })

  it("returns 404 when the slug doesn't match the signed-in account", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/account?slug=morabba3-9', cookie))
    expect(response.status).toBe(404)
  })
})

describe('PATCH /api/admin/account', () => {
  it('updates name, currency, staffDiscountPct and codePrefix', async () => {
    const { account, cookie } = await ownerCookie('choco')
    try {
      const response = await PATCH(
        withCookie('http://localhost/api/admin/account', cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', name: 'Choco Updated', currency: 'USD', staffDiscountPct: 40, codePrefix: 'cx' }),
        })
      )
      expect(response.status).toBe(200)
      const updated = await response.json()
      expect(updated.name).toBe('Choco Updated')
      expect(updated.currency).toBe('USD')
      expect(updated.staffDiscountPct).toBe(40)
      expect(updated.codePrefix).toBe('CX')
    } finally {
      await prisma.account.update({
        where: { id: account.id },
        data: { name: 'Choco', currency: 'EGP', staffDiscountPct: 30, codePrefix: 'CH' },
      })
    }
  })

  it('rejects staffDiscountPct outside 0-100', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await PATCH(
      withCookie('http://localhost/api/admin/account', cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', staffDiscountPct: 101 }),
      })
    )
    expect(response.status).toBe(400)
  })

  it('rejects a codePrefix that is not exactly 2 characters', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await PATCH(
      withCookie('http://localhost/api/admin/account', cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', codePrefix: 'ABC' }),
      })
    )
    expect(response.status).toBe(400)
  })

  it('rejects a codePrefix containing non-alphanumeric characters', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await PATCH(
      withCookie('http://localhost/api/admin/account', cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', codePrefix: '-A' }),
      })
    )
    expect(response.status).toBe(400)
  })

  it('returns 403 when a cashier calls it', async () => {
    const { cookie } = await cashierCookie('choco')
    const response = await PATCH(
      withCookie('http://localhost/api/admin/account', cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', name: 'Hacked By Cashier' }),
      })
    )
    expect(response.status).toBe(403)
    const unchanged = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    expect(unchanged.name).not.toBe('Hacked By Cashier')
  })

  it("never touches the other account's row", async () => {
    const { cookie } = await ownerCookie('choco')
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })

    const response = await PATCH(
      withCookie('http://localhost/api/admin/account', cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', name: 'Choco Renamed Again' }),
      })
    )
    expect(response.status).toBe(200)
    try {
      const morabba3After = await prisma.account.findUniqueOrThrow({ where: { id: morabba3.id } })
      expect(morabba3After.name).toBe(morabba3.name)
    } finally {
      await prisma.account.update({ where: { slug: 'choco' }, data: { name: 'Choco' } })
    }
  })
})

describe('accent colour (F2)', () => {
  function patch(cookie: string, body: Record<string, unknown>) {
    return PATCH(
      new Request('http://localhost/api/admin/account', {
        method: 'PATCH',
        headers: { cookie: `session=${cookie}` },
        body: JSON.stringify({ slug: 'choco', ...body }),
      }),
    )
  }

  it('saves a valid colour, refuses a bad one, and clears with null', async () => {
    const { account, cookie } = await ownerCookie('choco')
    try {
      const saved = await patch(cookie, { accentColor: '#0A7' })
      expect(saved.status).toBe(200)
      expect((await saved.json()).accentColor).toBe('#00aa77')

      const bad = await patch(cookie, { accentColor: 'red; background:url(x)' })
      expect(bad.status).toBe(400)
      expect((await prisma.account.findUniqueOrThrow({ where: { id: account.id } })).accentColor).toBe('#00aa77')

      const cleared = await patch(cookie, { accentColor: null })
      expect((await cleared.json()).accentColor).toBeNull()
    } finally {
      await prisma.account.update({ where: { id: account.id }, data: { accentColor: null } })
    }
  })
})
