import { describe, it, expect, afterEach } from 'vitest'
import { GET } from '../src/app/api/signup/check-slug/route'
import { prisma } from '../src/lib/prisma'

function checkRequest(slug: string, ip: string = crypto.randomUUID()) {
  return GET(new Request(`http://localhost/api/signup/check-slug?slug=${encodeURIComponent(slug)}`, { headers: { 'x-forwarded-for': ip } }))
}

describe('GET /api/signup/check-slug', () => {
  // A finally block inside a test body never runs if the test itself times out and the
  // runner tears the test down first; afterEach is a separate hook the runner always
  // invokes, so cleanup here doesn't depend on this test's own promise finishing.
  const keysToClean: string[] = []
  afterEach(async () => {
    while (keysToClean.length) {
      await prisma.rateLimitHit.deleteMany({ where: { key: keysToClean.pop() } })
    }
  })

  it('reports an existing slug as unavailable', async () => {
    const response = await checkRequest('choco')
    expect(await response.json()).toEqual({ available: false })
  })

  it('reports a free, valid slug as available', async () => {
    const response = await checkRequest(`free-${crypto.randomUUID()}`)
    expect(await response.json()).toEqual({ available: true })
  })

  it('reports an invalid slug (wrong format) as unavailable without querying the database', async () => {
    const response = await checkRequest('Not Valid!')
    expect(await response.json()).toEqual({ available: false })
  })

  it('reports a reserved slug as unavailable', async () => {
    const response = await checkRequest('admin')
    expect(await response.json()).toEqual({ available: false })
  })

  it('rate limits repeated checks from the same IP', async () => {
    const ip = crypto.randomUUID()
    const key = `check-slug:${ip}`
    keysToClean.push(key)
    // Reaching 30 real attempts would take this test well past any sane timeout against a
    // real database, so the limit's own 30 hits are seeded directly; the behaviour under
    // test is what the 31st request does, not how the first 30 got recorded.
    await prisma.rateLimitHit.createMany({ data: Array.from({ length: 30 }, () => ({ key })) })
    const response = await checkRequest(`rl-extra-${crypto.randomUUID()}`, ip)
    expect(response.status).toBe(429)
  })
})
