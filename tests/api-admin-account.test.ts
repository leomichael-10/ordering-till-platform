import { describe, it, expect } from 'vitest'
import { GET, PATCH } from '../src/app/api/admin/account/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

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
