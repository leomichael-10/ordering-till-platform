import { describe, it, expect, afterEach } from 'vitest'
import { checkRateLimit } from '../src/lib/rateLimit'
import { prisma } from '../src/lib/prisma'

describe('checkRateLimit', () => {
  afterEach(async () => {
    await prisma.rateLimitHit.deleteMany({ where: { key: { startsWith: 'test-' } } })
  })

  it('allows requests up to the limit, then rejects', async () => {
    const key = 'test-basic'
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(true)
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(true)
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(false)
  })

  it('does not record a hit for a rejected request', async () => {
    const key = 'test-no-write-on-reject'
    await checkRateLimit(key, 1, 60_000)
    await checkRateLimit(key, 1, 60_000) // rejected
    const count = await prisma.rateLimitHit.count({ where: { key } })
    expect(count).toBe(1)
  })

  it('keys are independent of each other', async () => {
    await checkRateLimit('test-a', 1, 60_000)
    expect((await checkRateLimit('test-b', 1, 60_000)).allowed).toBe(true)
  })
})
