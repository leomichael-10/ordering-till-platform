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
      const response = await passwordRequest(cookie, 'choco', { currentPassword: process.env.SEED_CHOCO_CASHIER_PASSWORD, newPassword: 'NewPassword123' })
      expect(response.status).toBe(200)
      const updated = await prisma.user.findUniqueOrThrow({ where: { id: omar.id } })
      expect(updated.mustChangePassword).toBe(false)
      expect(await argon2.verify(updated.passwordHash, 'NewPassword123')).toBe(true)
    } finally {
      const resetHash = await argon2.hash(process.env.SEED_CHOCO_CASHIER_PASSWORD!)
      await prisma.user.update({ where: { id: omar.id }, data: { passwordHash: resetHash, mustChangePassword: true } })
    }
  })

  it('returns 404 when the signed-in cashier\'s cookie is used against a different business\'s slug', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const ahmedBefore = await prisma.user.findUniqueOrThrow({
      where: { accountId_username: { accountId: morabba3.id, username: 'ahmed' } },
    })

    const response = await passwordRequest(cookie, 'morabba3-9', {
      currentPassword: process.env.SEED_MORABBA3_CASHIER_PASSWORD,
      newPassword: 'ShouldNeverApply123',
    })
    expect(response.status).toBe(404)

    const ahmedAfter = await prisma.user.findUniqueOrThrow({ where: { id: ahmedBefore.id } })
    expect(ahmedAfter.passwordHash).toBe(ahmedBefore.passwordHash)
  })

  it('rejects malformed JSON instead of crashing', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    const response = await POST(
      new Request('http://localhost/api/me/password', {
        method: 'POST',
        headers: { cookie: `session=${cookie}` },
        body: 'not json',
      })
    )
    expect(response.status).toBe(400)
  })

  it('rejects a request missing currentPassword or newPassword instead of crashing', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omar = await prisma.user.findUniqueOrThrow({ where: { accountId_username: { accountId: choco.id, username: 'omar' } } })
    const cookie = await createSessionToken({ userId: omar.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: true })

    const response = await passwordRequest(cookie, 'choco', {})
    expect(response.status).toBe(400)
  })
})
