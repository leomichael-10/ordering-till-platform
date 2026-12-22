import { describe, it, expect, afterEach } from 'vitest'
import { POST } from '../src/app/api/b/[slug]/session/route'
import { verifySessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

function sessionRequest(slug: string, body: unknown, ip: string = crypto.randomUUID()) {
  return POST(
    new Request(`http://localhost/api/b/${slug}/session`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip },
    }),
    { params: Promise.resolve({ slug }) }
  )
}

describe('POST /api/b/[slug]/session', () => {
  it('signs in a known cashier and sets a session cookie scoped to their account', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const response = await sessionRequest('choco', { username: 'omar', password: process.env.SEED_CHOCO_CASHIER_PASSWORD })
    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('HttpOnly')
    const token = setCookie.match(/session=([^;]+)/)?.[1]
    const payload = await verifySessionToken(decodeURIComponent(token ?? ''))
    expect(payload?.accountId).toBe(choco.id)
    expect(payload?.role).toBe('CASHIER')
  })

  it('returns the same status and body shape for an unknown username as for a wrong password', async () => {
    const ip = crypto.randomUUID()
    const unknownUser = await sessionRequest('choco', { username: 'nobody', password: 'whatever123' }, ip)
    const wrongPassword = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' }, ip)
    expect(unknownUser.status).toBe(wrongPassword.status)
    expect(await unknownUser.json()).toEqual(await wrongPassword.json())
  })

  it('returns the same status and body shape for a deactivated user as for a wrong password', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    await prisma.user.update({ where: { id: omar.id }, data: { active: false } })
    try {
      const ip = crypto.randomUUID()
      const deactivated = await sessionRequest('choco', { username: 'omar', password: process.env.SEED_CHOCO_CASHIER_PASSWORD }, ip)
      const wrongPassword = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' }, ip)
      expect(deactivated.status).toBe(wrongPassword.status)
      expect(await deactivated.json()).toEqual(await wrongPassword.json())
    } finally {
      await prisma.user.update({ where: { id: omar.id }, data: { active: true } })
    }
  })

  it('rejects malformed JSON instead of crashing', async () => {
    const response = await POST(
      new Request('http://localhost/api/b/choco/session', {
        method: 'POST', body: 'not json', headers: { 'x-forwarded-for': crypto.randomUUID() },
      }),
      { params: Promise.resolve({ slug: 'choco' }) }
    )
    expect(response.status).toBe(401)
  })

  it('rejects a request missing username or password instead of crashing', async () => {
    const response = await sessionRequest('choco', {})
    expect(response.status).toBe(401)
  })
})

describe('rate limiting', () => {
  // A finally block inside a test body never runs if the test itself times out and the
  // runner tears the test down first; afterEach is a separate hook the runner always
  // invokes, so cleanup here doesn't depend on this test's own promise finishing.
  const keysToClean: string[] = []
  afterEach(async () => {
    while (keysToClean.length) {
      await prisma.rateLimitHit.deleteMany({ where: { key: keysToClean.pop() } })
    }
  })

  it('returns 429 after 5 sign-in attempts against the same account from the same IP within a minute', async () => {
    const ip = crypto.randomUUID()
    const key = `session:${ip}:choco:omar`
    keysToClean.push(key)
    // Seeded directly rather than looped: a real-request loop that times out against the
    // remote database can leave its own hits behind outside this test's own cleanup.
    await prisma.rateLimitHit.createMany({ data: Array.from({ length: 5 }, () => ({ key })) })
    const sixth = await sessionRequest('choco', { username: 'omar', password: 'wrongpassword123' }, ip)
    expect(sixth.status).toBe(429)
  })

  it('returns 429 once the per-IP ceiling of 60 sign-in attempts in a minute is reached, regardless of username', async () => {
    const ip = crypto.randomUUID()
    const key = `session-ip:${ip}`
    keysToClean.push(key)
    // Reaching 60 real attempts would take this test well past any sane timeout against a
    // real database, so the ceiling's own 60 hits are seeded directly; the behaviour under
    // test is what the 61st request does, not how the first 60 got recorded.
    await prisma.rateLimitHit.createMany({ data: Array.from({ length: 60 }, () => ({ key })) })
    const response = await sessionRequest('choco', { username: 'one-more', password: 'wrongpassword123' }, ip)
    expect(response.status).toBe(429)
  })
})
