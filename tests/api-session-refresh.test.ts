import { describe, it, expect } from 'vitest'
import { GET } from '../src/app/api/session/refresh/route'
import { createSessionToken, verifySessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

function refreshRequest(slug: string | undefined, cookie: string | undefined) {
  const url = slug ? `http://localhost/api/session/refresh?slug=${slug}` : 'http://localhost/api/session/refresh'
  return GET(new Request(url, { headers: cookie ? { cookie: `session=${cookie}` } : {} }))
}

describe('GET /api/session/refresh', () => {
  it('reissues the cookie with the database role and sends the browser to that role\'s home, breaking a till/waiter redirect loop', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const sara = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'sara' } } })
    // Simulate an owner changing sara's role after her session token was already issued:
    // the token still claims WAITER, the database now says CASHIER.
    await prisma.user.update({ where: { id: sara.id }, data: { role: 'CASHIER' } })
    try {
      const staleCookie = await createSessionToken({ userId: sara.id, accountId: choco.id, role: 'WAITER', mustChangePassword: false })
      const response = await refreshRequest('choco', staleCookie)
      expect(response.status).toBe(307)
      expect(response.headers.get('location')).toContain('/choco/till')
      const setCookie = response.headers.get('set-cookie') ?? ''
      const token = setCookie.match(/session=([^;]+)/)?.[1]
      const payload = await verifySessionToken(decodeURIComponent(token ?? ''))
      expect(payload?.role).toBe('CASHIER')
    } finally {
      await prisma.user.update({ where: { id: sara.id }, data: { role: 'WAITER' } })
    }
  })

  it('sends a signed-out visitor to the staff sign-in page', async () => {
    const response = await refreshRequest('choco', undefined)
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toContain('/choco/staff')
  })

  it('sends a cashier who must change their password to the change-password page', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    await prisma.user.update({ where: { id: omar.id }, data: { mustChangePassword: true } })
    const staleCookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: false })
    const response = await refreshRequest('choco', staleCookie)
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toContain('/choco/change-password')
  })

  it('returns 400 when slug is missing', async () => {
    const response = await refreshRequest(undefined, undefined)
    expect(response.status).toBe(400)
  })

  it('rejects a slug shaped like a protocol-relative URL instead of building an open-redirect Location from it', async () => {
    const response = await refreshRequest(encodeURIComponent('/evil.example.com'), undefined)
    expect(response.status).toBe(400)
    expect(response.headers.get('location')).toBeNull()
  })
})
