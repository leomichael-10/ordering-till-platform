import { describe, it, expect } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import { requireStaff, requireOwner, UnauthenticatedError, TenantMismatchError, ForbiddenRoleError } from '../src/lib/auth'

async function cookieFor(slug: string, username: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })
  return createSessionToken({ userId: user.id, accountId: account.id, role: user.role, mustChangePassword: user.mustChangePassword })
}

describe('requireStaff', () => {
  it('resolves for a cashier signed in to their own account', async () => {
    const cookie = await cookieFor('choco', 'omar')
    const result = await requireStaff(cookie, 'choco')
    expect(result.role).toBe('CASHIER')
  })

  it('rejects with TenantMismatchError when the cookie is for a different account than the slug', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireStaff(cookie, 'morabba3-9')).rejects.toThrow(TenantMismatchError)
  })

  it('rejects with TenantMismatchError for a slug that does not exist', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireStaff(cookie, 'no-such-business')).rejects.toThrow(TenantMismatchError)
  })

  it('rejects with UnauthenticatedError when there is no cookie', async () => {
    await expect(requireStaff(undefined, 'choco')).rejects.toThrow(UnauthenticatedError)
  })

  it('rejects a deactivated user even with a still-valid token', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await cookieFor('choco', 'omar')
    await prisma.user.update({ where: { id: omar.id }, data: { active: false } })
    try {
      await expect(requireStaff(cookie, 'choco')).rejects.toThrow(UnauthenticatedError)
    } finally {
      await prisma.user.update({ where: { id: omar.id }, data: { active: true } })
    }
  })
})

describe('requireOwner', () => {
  it('resolves for an owner', async () => {
    const cookie = await cookieFor('choco', 'owner')
    const result = await requireOwner(cookie, 'choco')
    expect(result.role).toBe('OWNER')
  })

  it('rejects a cashier with ForbiddenRoleError', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireOwner(cookie, 'choco')).rejects.toThrow(ForbiddenRoleError)
  })
})
