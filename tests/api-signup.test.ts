import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/signup/route'
import { prisma } from '../src/lib/prisma'

function signupRequest(body: unknown) {
  return POST(new Request('http://localhost/api/signup', { method: 'POST', body: JSON.stringify(body) }))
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
    } finally {
      await prisma.account.deleteMany({ where: { slug: 'phase2-test-biz-happy-path' } })
    }
  })
})
