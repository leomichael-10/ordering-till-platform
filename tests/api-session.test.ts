import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/b/[slug]/session/route'
import { verifySessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

function sessionRequest(slug: string, body: unknown) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/session`, { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ slug }) }
  )
}

describe('POST /api/b/[slug]/session', () => {
  it('signs in a known cashier and sets a session cookie scoped to their account', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const response = await sessionRequest('choco', { username: 'omar', password: 'ChocoCashier123' })
    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('HttpOnly')
    const token = setCookie.match(/session=([^;]+)/)?.[1]
    const payload = await verifySessionToken(decodeURIComponent(token ?? ''))
    expect(payload?.accountId).toBe(choco.id)
    expect(payload?.role).toBe('CASHIER')
  })

  it('returns the same status and body shape for an unknown username as for a wrong password', async () => {
    const unknownUser = await sessionRequest('choco', { username: 'nobody', password: 'whatever123' })
    const wrongPassword = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' })
    expect(unknownUser.status).toBe(wrongPassword.status)
    expect(await unknownUser.json()).toEqual(await wrongPassword.json())
  })

  it('returns the same status and body shape for a deactivated user as for a wrong password', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    await prisma.user.update({ where: { id: omar.id }, data: { active: false } })
    try {
      const deactivated = await sessionRequest('choco', { username: 'omar', password: 'ChocoCashier123' })
      const wrongPassword = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' })
      expect(deactivated.status).toBe(wrongPassword.status)
      expect(await deactivated.json()).toEqual(await wrongPassword.json())
    } finally {
      await prisma.user.update({ where: { id: omar.id }, data: { active: true } })
    }
  })

  it('rejects malformed JSON instead of crashing', async () => {
    const response = await POST(
      new Request('http://localhost/api/b/choco/session', { method: 'POST', body: 'not json' }),
      { params: Promise.resolve({ slug: 'choco' }) }
    )
    expect(response.status).toBe(401)
  })

  it('rejects a request missing username or password instead of crashing', async () => {
    const response = await sessionRequest('choco', {})
    expect(response.status).toBe(401)
  })
})
