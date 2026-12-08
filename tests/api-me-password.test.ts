import { describe, it, expect } from 'vitest'
import { POST } from '../src/app/api/me/password/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'
import argon2 from 'argon2'

async function passwordRequest(cookie: string, slug: string, body: unknown) {
  return POST(new Request(`http://localhost/api/me/password`, {
    method: 'POST',
    headers: { cookie: `session=${cookie}` },
    body: JSON.stringify({ ...body as object, slug }),
  }))
}

describe('POST /api/me/password', () => {
  it('rejects the wrong current password and changes nothing', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    const response = await passwordRequest(cookie, 'choco', { currentPassword: 'wrong', newPassword: 'NewPassword123' })
    expect(response.status).toBe(401)
    const stillSame = await prisma.user.findUniqueOrThrow({ where: { id: omar.id } })
    expect(stillSame.mustChangePassword).toBe(true)
  })

  it('changes the password and clears mustChangePassword on a correct current password', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    try {
      const response = await passwordRequest(cookie, 'choco', { currentPassword: 'ChocoCashier123', newPassword: 'NewPassword123' })
      expect(response.status).toBe(200)
      const updated = await prisma.user.findUniqueOrThrow({ where: { id: omar.id } })
      expect(updated.mustChangePassword).toBe(false)
      expect(await argon2.verify(updated.passwordHash, 'NewPassword123')).toBe(true)
    } finally {
      const resetHash = await argon2.hash('ChocoCashier123')
      await prisma.user.update({ where: { id: omar.id }, data: { passwordHash: resetHash, mustChangePassword: true } })
    }
  })
})
