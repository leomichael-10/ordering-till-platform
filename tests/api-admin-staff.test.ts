import { describe, it, expect, afterAll } from 'vitest'
import { GET, POST } from '../src/app/api/admin/staff/route'
import { PATCH } from '../src/app/api/admin/staff/[id]/route'
import { GET as tillOrdersGET } from '../src/app/api/till/orders/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'
import argon2 from 'argon2'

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

describe('GET /api/admin/staff', () => {
  it('returns only the signed-in account\'s users', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/staff?slug=choco', cookie))
    expect(response.status).toBe(200)
    const users = await response.json()
    expect(users.every((u: { accountId: string }) => u.accountId === account.id)).toBe(true)
  })

  it('never includes passwordHash in the response', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/staff?slug=choco', cookie))
    const users = await response.json()
    expect(users.length).toBeGreaterThan(0)
    expect(users.every((u: Record<string, unknown>) => !('passwordHash' in u))).toBe(true)
  })

  it('returns 403 when a cashier calls it', async () => {
    const { cookie } = await cashierCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/staff?slug=choco', cookie))
    expect(response.status).toBe(403)
  })

  it("returns 404 when the slug doesn't match the signed-in account", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/staff?slug=morabba3-9', cookie))
    expect(response.status).toBe(404)
  })
})

describe('POST /api/admin/staff', () => {
  it('rejects a password under 8 characters', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/staff', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', username: 'shorty', displayName: 'Shorty', role: 'CASHIER', password: 'short' }),
      })
    )
    expect(response.status).toBe(400)
  })

  it('rejects a duplicate username within the same account', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/staff', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', username: 'omar', displayName: 'Omar Two', role: 'CASHIER', password: 'LongEnough123' }),
      })
    )
    expect(response.status).toBe(409)
  })

  it('allows the same username that already exists in the other account', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/staff', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', username: 'ahmed', displayName: 'Choco Ahmed', role: 'CASHIER', password: 'LongEnough123' }),
      })
    )
    expect(response.status).toBe(201)
    const created = await response.json()
    try {
      expect(created.accountId).toBe(account.id)
    } finally {
      await prisma.user.delete({ where: { id: created.id } })
    }
  })

  it('never includes passwordHash in the response', async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/staff', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', username: 'no-hash-leak', displayName: 'No Hash Leak', role: 'CASHIER', password: 'LongEnough123' }),
      })
    )
    const created = await response.json()
    try {
      expect('passwordHash' in created).toBe(false)
    } finally {
      await prisma.user.delete({ where: { id: created.id } })
    }
  })

  it('returns 403 when a cashier calls it', async () => {
    const { cookie } = await cashierCookie('choco')
    const response = await POST(
      withCookie('http://localhost/api/admin/staff', cookie, {
        method: 'POST',
        body: JSON.stringify({ slug: 'choco', username: 'should-not-exist', displayName: 'Nope', role: 'CASHIER', password: 'LongEnough123' }),
      })
    )
    expect(response.status).toBe(403)
    const stillAbsent = await prisma.user.findFirst({ where: { username: 'should-not-exist' } })
    expect(stillAbsent).toBeNull()
  })
})

describe('PATCH /api/admin/staff/[id]', () => {
  it('rejects a reset password under 8 characters', async () => {
    const { cookie, owner } = await ownerCookie('choco')
    const cashier = await prisma.user.findFirstOrThrow({ where: { accountId: owner.accountId, role: 'CASHIER' } })
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${cashier.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', password: 'short' }),
      }),
      { params: Promise.resolve({ id: cashier.id }) }
    )
    expect(response.status).toBe(400)
  })

  it('sets mustChangePassword back to true when the password is reset', async () => {
    const { cookie, owner } = await ownerCookie('choco')
    const cashier = await prisma.user.findFirstOrThrow({ where: { accountId: owner.accountId, role: 'CASHIER' } })
    const originalHash = cashier.passwordHash
    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/staff/${cashier.id}`, cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', password: 'NewStartingPass123' }),
        }),
        { params: Promise.resolve({ id: cashier.id }) }
      )
      expect(response.status).toBe(200)
      const returned = await response.json()
      expect('passwordHash' in returned).toBe(false)
      const updated = await prisma.user.findUniqueOrThrow({ where: { id: cashier.id } })
      expect(updated.mustChangePassword).toBe(true)
      expect(await argon2.verify(updated.passwordHash, 'NewStartingPass123')).toBe(true)
    } finally {
      await prisma.user.update({ where: { id: cashier.id }, data: { passwordHash: originalHash, mustChangePassword: true } })
    }
  })

  it('returns 403 when a cashier calls it', async () => {
    const { owner } = await ownerCookie('choco')
    const cashier = await prisma.user.findFirstOrThrow({ where: { accountId: owner.accountId, role: 'CASHIER' } })
    const { cookie } = await cashierCookie('choco')
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${cashier.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', displayName: 'Should Not Change' }),
      }),
      { params: Promise.resolve({ id: cashier.id }) }
    )
    expect(response.status).toBe(403)
    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: cashier.id } })
    expect(unchanged.displayName).not.toBe('Should Not Change')
  })

  it("returns 404 when the slug doesn't match the signed-in account", async () => {
    const { cookie, owner } = await ownerCookie('choco')
    const cashier = await prisma.user.findFirstOrThrow({ where: { accountId: owner.accountId, role: 'CASHIER' } })
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${cashier.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'morabba3-9', displayName: 'Should Not Change' }),
      }),
      { params: Promise.resolve({ id: cashier.id }) }
    )
    expect(response.status).toBe(404)
  })

  it("returns 404 for a user belonging to the other account", async () => {
    const { cookie } = await ownerCookie('choco')
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const theirUser = await prisma.user.findFirstOrThrow({ where: { accountId: morabba3.id, role: 'CASHIER' } })

    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${theirUser.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', displayName: 'Hacked Name' }),
      }),
      { params: Promise.resolve({ id: theirUser.id }) }
    )
    expect(response.status).toBe(404)
    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: theirUser.id } })
    expect(unchanged.displayName).toBe(theirUser.displayName)
  })

  it('refuses to deactivate the last active owner', async () => {
    const { cookie, owner } = await ownerCookie('choco')
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${owner.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', active: false }),
      }),
      { params: Promise.resolve({ id: owner.id }) }
    )
    expect(response.status).toBe(400)
    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })
    expect(unchanged.active).toBe(true)
  })

  it('refuses to demote the last active owner to CASHIER', async () => {
    const { cookie, owner } = await ownerCookie('choco')
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${owner.id}`, cookie, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', role: 'CASHIER' }),
      }),
      { params: Promise.resolve({ id: owner.id }) }
    )
    expect(response.status).toBe(400)
    const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })
    expect(unchanged.role).toBe('OWNER')
  })

  it('allows deactivating an owner when another active owner still exists', async () => {
    const { account, cookie, owner } = await ownerCookie('choco')
    const secondOwnerHash = await argon2.hash('SecondOwner123')
    const secondOwner = await prisma.user.create({
      data: {
        accountId: account.id,
        username: 'second-owner-test',
        displayName: 'Second Owner',
        passwordHash: secondOwnerHash,
        role: 'OWNER',
        mustChangePassword: false,
      },
    })
    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/staff/${owner.id}`, cookie, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', active: false }),
        }),
        { params: Promise.resolve({ id: owner.id }) }
      )
      expect(response.status).toBe(200)
    } finally {
      await prisma.user.update({ where: { id: owner.id }, data: { active: true } })
      await prisma.user.delete({ where: { id: secondOwner.id } })
    }
  })
})

describe('changing a role (E6)', () => {
  it('lets the owner change a cashier to a waiter, and the till refuses that person on the next request', async () => {
    const { cookie: owner } = await ownerCookie('choco')
    const { cashier, cookie: cashierToken } = await cashierCookie('choco')
    const before = await tillOrdersGET(withCookie('http://localhost/api/till/orders?slug=choco', cashierToken))
    expect(before.status).toBe(200)
    try {
      const response = await PATCH(
        withCookie(`http://localhost/api/admin/staff/${cashier.id}`, owner, {
          method: 'PATCH',
          body: JSON.stringify({ slug: 'choco', role: 'WAITER' }),
        }),
        { params: Promise.resolve({ id: cashier.id }) }
      )
      expect(response.status).toBe(200)
      expect((await response.json()).role).toBe('WAITER')
      const after = await tillOrdersGET(withCookie('http://localhost/api/till/orders?slug=choco', cashierToken))
      expect(after.status).toBe(403)
    } finally {
      await prisma.user.update({ where: { id: cashier.id }, data: { role: 'CASHIER' } })
    }
  })

  it('refuses an unknown role', async () => {
    const { cookie: owner } = await ownerCookie('choco')
    const { cashier } = await cashierCookie('choco')
    const response = await PATCH(
      withCookie(`http://localhost/api/admin/staff/${cashier.id}`, owner, {
        method: 'PATCH',
        body: JSON.stringify({ slug: 'choco', role: 'ADMIN' }),
      }),
      { params: Promise.resolve({ id: cashier.id }) }
    )
    expect(response.status).toBe(400)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: cashier.id } })).role).toBe('CASHIER')
  })
})
