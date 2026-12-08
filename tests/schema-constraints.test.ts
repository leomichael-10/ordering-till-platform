import { describe, it, expect } from 'vitest'
import { prisma } from '../src/lib/prisma'

describe('database constraint: one current event per account', () => {
  it('rejects a second isCurrent=true event for the same account at the database level', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    let thrown: unknown = null
    let createdId: string | null = null
    try {
      const event = await prisma.event.create({
        data: { accountId: choco.id, name: 'Rogue duplicate current event', isCurrent: true, staffDiscountPct: 30 },
      })
      createdId = event.id
    } catch (error) {
      thrown = error
    } finally {
      if (createdId) await prisma.event.delete({ where: { id: createdId } })
    }
    expect(thrown).not.toBeNull()
  })
})
