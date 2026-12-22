import { describe, it, expect, afterEach } from 'vitest'
import { POST } from '../src/app/api/signup/route'
import { prisma } from '../src/lib/prisma'
import { defaultCodePrefix } from '../src/lib/codePrefix'

function signupRequest(body: unknown, ip: string = crypto.randomUUID()) {
  return POST(new Request('http://localhost/api/signup', {
    method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': ip },
  }))
}

const validInviteCode = process.env.INVITE_CODE as string

describe('POST /api/signup', () => {
  it('rejects a request with a missing or wrong invite code, and creates nothing', async () => {
    const response = await signupRequest({
      businessName: 'Test Biz', slug: 'phase2-test-biz-no-invite',
      username: 'owner', password: 'StartingPass123', inviteCode: 'wrong-code',
    })
    expect(response.status).toBe(401)
    const account = await prisma.account.findUnique({ where: { slug: 'phase2-test-biz-no-invite' } })
    expect(account).toBeNull()
  })

  it('rejects a missing invite code even when INVITE_CODE env var is unset', async () => {
    const originalInviteCode = process.env.INVITE_CODE
    delete process.env.INVITE_CODE
    try {
      const response = await signupRequest({
        businessName: 'Test Biz', slug: 'phase2-test-biz-unset-env',
        username: 'owner', password: 'StartingPass123',
      })
      expect(response.status).toBe(401)
      const account = await prisma.account.findUnique({ where: { slug: 'phase2-test-biz-unset-env' } })
      expect(account).toBeNull()
    } finally {
      process.env.INVITE_CODE = originalInviteCode
    }
  })

  it('rejects malformed JSON instead of crashing', async () => {
    const response = await POST(new Request('http://localhost/api/signup', {
      method: 'POST', body: 'not json', headers: { 'x-forwarded-for': crypto.randomUUID() },
    }))
    expect(response.status).toBe(400)
  })

  it('rejects a request missing required fields instead of crashing', async () => {
    const response = await signupRequest({ inviteCode: validInviteCode })
    expect(response.status).toBe(400)
  })

  it('rejects a true concurrent duplicate slug race with 409, not 500', async () => {
    const slug = 'phase2-test-biz-race'
    try {
      const [first, second] = await Promise.all([
        signupRequest({ businessName: 'Race A', slug, username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode }),
        signupRequest({ businessName: 'Race B', slug, username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode }),
      ])
      const statuses = [first.status, second.status].sort()
      expect(statuses).toEqual([200, 409])
    } finally {
      await prisma.account.deleteMany({ where: { slug: 'phase2-test-biz-race' } })
    }
  })

  it('rejects a reserved slug', async () => {
    const response = await signupRequest({
      businessName: 'Admin Biz', slug: 'admin',
      username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode,
    })
    expect(response.status).toBe(400)
  })

  it('rejects a slug that is already taken', async () => {
    const response = await signupRequest({
      businessName: 'Fake Choco', slug: 'choco',
      username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode,
    })
    expect(response.status).toBe(409)
  })

  it('creates an account, its owner, and a current "First event" with a valid invite code', async () => {
    const slug = 'phase2-test-biz-happy-path'
    try {
      const response = await signupRequest({
        businessName: 'Test Biz', slug,
        username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode,
      })
      expect(response.status).toBe(200)
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const owner = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username: 'owner' } } })
      expect(owner.role).toBe('OWNER')
      const events = await prisma.event.findMany({ where: { accountId: account.id } })
      expect(events).toHaveLength(1)
      expect(events[0].isCurrent).toBe(true)
      expect(events[0].name).toBe('First event')
      expect(account.codePrefix).toBe(defaultCodePrefix(slug))
    } finally {
      await prisma.account.deleteMany({ where: { slug: 'phase2-test-biz-happy-path' } })
    }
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

  it('returns 429 after 10 signup attempts from the same IP within an hour', async () => {
    const ip = crypto.randomUUID()
    const key = `signup:${ip}`
    keysToClean.push(key)
    // Seeded directly rather than looped: a real-request loop that times out against the
    // remote database can leave its own accounts/hits behind outside this test's own cleanup.
    await prisma.rateLimitHit.createMany({ data: Array.from({ length: 10 }, () => ({ key })) })
    const eleventh = await signupRequest(
      { businessName: 'X', slug: `rl-${crypto.randomUUID()}`, username: 'owner', password: 'StartingPass123', inviteCode: validInviteCode },
      ip
    )
    expect(eleventh.status).toBe(429)
  })
})
