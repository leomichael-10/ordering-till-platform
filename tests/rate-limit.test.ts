import { describe, it, expect, afterEach, vi } from 'vitest'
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

  it('occasionally clears out hits older than 24 hours, without a cron', async () => {
    const oldKey = 'test-old-hit'
    await prisma.rateLimitHit.create({ data: { key: oldKey, createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } })
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0)
    try {
      await checkRateLimit('test-trigger-cleanup', 10, 60_000)
    } finally {
      randomSpy.mockRestore()
    }
    expect(await prisma.rateLimitHit.count({ where: { key: oldKey } })).toBe(0)
  })
})
