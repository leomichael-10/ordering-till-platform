import { describe, it, expect } from 'vitest'
import { execSync } from 'node:child_process'
import { prisma } from '../src/lib/prisma'

const SLUGS = ['choco', 'morabba3-9'] as const

describe('seed data: tenant isolation', () => {
  it('creates exactly two accounts with the expected slugs', async () => {
    const accounts = await prisma.account.findMany({
      where: { slug: { in: [...SLUGS] } },
    })
    expect(accounts).toHaveLength(2)
  })

  it('gives each account exactly one owner and one cashier', async () => {
    for (const slug of SLUGS) {
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const owners = await prisma.user.count({ where: { accountId: account.id, role: 'OWNER' } })
      const cashiers = await prisma.user.count({ where: { accountId: account.id, role: 'CASHIER' } })
      expect(owners).toBe(1)
      expect(cashiers).toBe(1)
    }
  })

  it('allows the same username "owner" to exist in both accounts', async () => {
    const owners = await prisma.user.findMany({ where: { username: 'owner' } })
    expect(owners).toHaveLength(2)
    expect(new Set(owners.map((u) => u.accountId)).size).toBe(2)
  })

  it('refuses to create a second account with an existing slug', async () => {
    await expect(
      prisma.account.create({ data: { name: 'Fake Choco', slug: 'choco' } })
    ).rejects.toThrow()
  })

  it('gives each account exactly 6 menu items with no name overlap between accounts', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    const chocoItems = await prisma.menuItem.findMany({ where: { accountId: choco.id } })
    const morabba3Items = await prisma.menuItem.findMany({ where: { accountId: morabba3.id } })
    expect(chocoItems).toHaveLength(6)
    expect(morabba3Items).toHaveLength(6)
    const chocoNames = new Set(chocoItems.map((i) => i.name))
    expect(morabba3Items.filter((i) => chocoNames.has(i.name))).toHaveLength(0)
  })

  it('stores every menu item price as an integer number of piastres', async () => {
    const items = await prisma.menuItem.findMany()
    for (const item of items) {
      expect(Number.isInteger(item.priceCents)).toBe(true)
    }
  })

  it('gives each account exactly one current event named "First event"', async () => {
    for (const slug of SLUGS) {
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const current = await prisma.event.findMany({ where: { accountId: account.id, isCurrent: true } })
      expect(current).toHaveLength(1)
      expect(current[0].name).toBe('First event')
    }
  })

  it('re-running the seed script does not duplicate rows', () => {
    execSync('npm run prisma:seed', { stdio: 'inherit' })
  })

  it('still has exactly 2 accounts, 4 users and 12 menu items after reseeding', async () => {
    expect(await prisma.account.count()).toBe(2)
    expect(await prisma.user.count()).toBe(4)
    expect(await prisma.menuItem.count()).toBe(12)
  })
})

describe('prisma client singleton', () => {
  it('returns the same instance on repeated import', async () => {
    const mod1 = await import('../src/lib/prisma')
    const mod2 = await import('../src/lib/prisma')
    expect(mod1.prisma).toBe(mod2.prisma)
  })
})
