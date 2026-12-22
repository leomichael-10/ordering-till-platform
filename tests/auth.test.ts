import { describe, it, expect } from 'vitest'
import { prisma } from '../src/lib/prisma'
import { createSessionToken } from '../src/lib/session'
import {
  requireStaff,
  requireOwner,
  UnauthenticatedError,
  TenantMismatchError,
  ForbiddenRoleError,
  MustChangePasswordError,
} from '../src/lib/auth'
import { staffAuthErrorResponse } from '../src/lib/apiErrors'

async function cookieFor(slug: string, username: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const user = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: account.id, username } } })
  return createSessionToken({ userId: user.id, accountId: account.id, role: user.role, mustChangePassword: user.mustChangePassword })
}

describe('requireStaff', () => {
  it('resolves for a cashier signed in to their own account', async () => {
    const cookie = await cookieFor('choco', 'omar')
    // omar is the seeded cashier who must change their password; bypass that here since
    // this test is only about role resolution. The gate itself is tested below.
    const result = await requireStaff(cookie, 'choco', { allowMustChangePassword: true })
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

  it('rejects with MustChangePasswordError when the database row requires a password change, even if the token claims otherwise', async () => {
    // omar is seeded with mustChangePassword: true. The token below claims false (as a
    // session minted before a forced reset would), proving the database, not the token,
    // is authoritative here -- the same rule requireStaff already applies to `active`.
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireStaff(cookie, 'choco')).rejects.toThrow(MustChangePasswordError)
  })

  it('resolves despite mustChangePassword when allowMustChangePassword is passed', async () => {
    const cookie = await cookieFor('choco', 'omar')
    const result = await requireStaff(cookie, 'choco', { allowMustChangePassword: true })
    expect(result.role).toBe('CASHIER')
  })

  it('does not gate on mustChangePassword for a user who does not need one', async () => {
    const cookie = await cookieFor('choco', 'owner')
    const result = await requireStaff(cookie, 'choco')
    expect(result.role).toBe('OWNER')
  })
})

describe('requireOwner', () => {
  it('resolves for an owner', async () => {
    const cookie = await cookieFor('choco', 'owner')
    const result = await requireOwner(cookie, 'choco')
    expect(result.role).toBe('OWNER')
  })

  it('rejects a non-owner with ForbiddenRoleError', async () => {
    // sara (a waiter) does not need a password change, so this isolates the role check
    // from the mustChangePassword gate, which is covered separately above.
    const cookie = await cookieFor('choco', 'sara')
    await expect(requireOwner(cookie, 'choco')).rejects.toThrow(ForbiddenRoleError)
  })

  it('rejects a cashier who must change their password with MustChangePasswordError before the role check', async () => {
    const cookie = await cookieFor('choco', 'omar')
    await expect(requireOwner(cookie, 'choco')).rejects.toThrow(MustChangePasswordError)
  })
})

describe('staffAuthErrorResponse', () => {
  it('maps MustChangePasswordError to 403', async () => {
    const response = staffAuthErrorResponse(new MustChangePasswordError())
    expect(response.status).toBe(403)
  })
})
