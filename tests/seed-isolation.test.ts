import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { execSync } from 'node:child_process'
import { prisma } from '../src/lib/prisma'

const SLUGS = ['choco', 'morabba3-9'] as const
const SEED_TIMEOUT_MS = 90_000
const SEED_MAX_ATTEMPTS = 3 // 1 try + up to 2 retries

function isDroppedConnectionError(error: unknown): boolean {
  const text = [
    error instanceof Error ? error.message : String(error),
    (error as { stdout?: Buffer | string })?.stdout?.toString?.() ?? '',
    (error as { stderr?: Buffer | string })?.stderr?.toString?.() ?? '',
  ].join('\n')
  return text.includes('P1017') || text.includes('P1001')
}

/**
 * Runs the seed script as its own process, the same way every test in this file always has.
 * Two problems that only ever showed up against the real dev database, fixed here instead of
 * in the seed script itself (a plain `npm run prisma:seed` from a terminal is still fine as is):
 *  - `execSync`'s own `timeout` kills a stalled child after 90s. The vitest test timeout alone
 *    cannot: a blocked synchronous call never lets the event loop run the timer that would
 *    enforce it, so a dropped connection the seed script never notices can hang the whole file.
 *  - A dropped connection (P1017, or P1001 while reconnecting) is retried, since it is a real
 *    but transient failure, not a bug. Any other failure — including the seed script running
 *    to completion but a test's own assertions afterward failing — is never retried here; that
 *    happens outside this function, after it returns.
 */
function runSeed(): void {
  let lastError: unknown
  for (let attempt = 1; attempt <= SEED_MAX_ATTEMPTS; attempt++) {
    try {
      execSync('npm run prisma:seed', { timeout: SEED_TIMEOUT_MS })
      return
    } catch (error) {
      lastError = error
      if (attempt === SEED_MAX_ATTEMPTS || !isDroppedConnectionError(error)) throw error
    }
  }
  throw lastError
}

// A test file run that times out mid-execSync can leave a stray event behind
// (the cleanup `finally` block does not reliably run once Vitest has already
// reported the timeout). Self-heal before asserting exact counts, so a prior
// run's leak cannot cascade into this one.
beforeAll(async () => {
  for (const slug of SLUGS) {
    const account = await prisma.account.findUnique({ where: { slug } })
    if (account) {
      await prisma.event.deleteMany({ where: { accountId: account.id, name: { not: 'First event' } } })
    }
  }
})

describe('seed data: tenant isolation', () => {
  it('creates exactly two accounts with the expected slugs', async () => {
    const accounts = await prisma.account.findMany({
      where: { slug: { in: [...SLUGS] } },
    })
    expect(accounts).toHaveLength(2)
  })

  it('gives each account exactly one owner, one cashier and one waiter', async () => {
    for (const slug of SLUGS) {
      const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
      const owners = await prisma.user.count({ where: { accountId: account.id, role: 'OWNER' } })
      const cashiers = await prisma.user.count({ where: { accountId: account.id, role: 'CASHIER' } })
      const waiters = await prisma.user.count({ where: { accountId: account.id, role: 'WAITER' } })
      expect(waiters).toBe(1)
      expect(owners).toBe(1)
      expect(cashiers).toBe(1)
    }
  })

  it('allows the same username "owner" to exist in both accounts', async () => {
    const accounts = await prisma.account.findMany({ where: { slug: { in: [...SLUGS] } } })
    const accountIds = accounts.map((a) => a.id)
    const owners = await prisma.user.findMany({
      where: { username: 'owner', accountId: { in: accountIds } },
    })
    expect(owners).toHaveLength(2)
    expect(new Set(owners.map((u) => u.accountId)).size).toBe(2)
  })

  it('refuses to create a second account with an existing slug', async () => {
    await expect(
      prisma.account.create({ data: { name: 'Fake Choco', slug: 'choco', codePrefix: 'XX' } })
    ).rejects.toThrow()
  })

  it('gives Choco codePrefix CH and Morabba3-9 codePrefix M9', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const morabba3 = await prisma.account.findUniqueOrThrow({ where: { slug: 'morabba3-9' } })
    expect(choco.codePrefix).toBe('CH')
    expect(morabba3.codePrefix).toBe('M9')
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
    runSeed()
  }, SEED_TIMEOUT_MS * SEED_MAX_ATTEMPTS + 10_000)

  it('still has exactly 2 accounts, 4 users, 12 menu items and 2 events for the two tenants after reseeding', async () => {
    const accounts = await prisma.account.findMany({ where: { slug: { in: [...SLUGS] } } })
    expect(accounts).toHaveLength(2)
    const accountIds = accounts.map((a) => a.id)
    expect(await prisma.user.count({ where: { accountId: { in: accountIds } } })).toBe(6)
    expect(await prisma.menuItem.count({ where: { accountId: { in: accountIds } } })).toBe(12)
    expect(await prisma.event.count({ where: { accountId: { in: accountIds } } })).toBe(2)
  })
})

describe('re-seeding resets drift from the fixtures', () => {
  it('restores a seeded user\'s role, active and mustChangePassword flags', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const omarBefore = await prisma.user.findUniqueOrThrow({
      where: { accountId_username: { accountId: choco.id, username: 'omar' } },
    })
    await prisma.user.update({
      where: { id: omarBefore.id },
      data: { role: 'OWNER', active: false, mustChangePassword: false },
    })

    runSeed()

    const omarAfter = await prisma.user.findUniqueOrThrow({ where: { id: omarBefore.id } })
    expect(omarAfter.role).toBe('CASHIER')
    expect(omarAfter.active).toBe(true)
    expect(omarAfter.mustChangePassword).toBe(true)
  }, SEED_TIMEOUT_MS * SEED_MAX_ATTEMPTS + 10_000)

  it('restores the account\'s currency and staffDiscountPct', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    await prisma.account.update({
      where: { id: choco.id },
      data: { currency: 'USD', staffDiscountPct: 99 },
    })

    runSeed()

    const chocoAfter = await prisma.account.findUniqueOrThrow({ where: { id: choco.id } })
    expect(chocoAfter.currency).toBe('EGP')
    expect(chocoAfter.staffDiscountPct).toBe(30)
  }, SEED_TIMEOUT_MS * SEED_MAX_ATTEMPTS + 10_000)

  // A finally block inside a test body never runs if the test itself times out and the
  // runner tears the test down first (this is exactly how a prior run of this test once
  // left a stray "Winter party" event behind); afterEach is a separate hook the runner
  // always invokes, so cleanup here doesn't depend on this test's own promise finishing.
  let laterEventId: string | undefined
  afterEach(async () => {
    if (laterEventId) {
      await prisma.event.delete({ where: { id: laterEventId } }).catch(() => {})
      laterEventId = undefined
    }
  })

  it('clears isCurrent on any other event, leaving only "First event" current', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const firstEvent = await prisma.event.findFirstOrThrow({
      where: { accountId: choco.id, name: 'First event' },
    })
    await prisma.event.update({ where: { id: firstEvent.id }, data: { isCurrent: false } })
    const laterEvent = await prisma.event.create({
      data: {
        accountId: choco.id,
        name: 'Winter party',
        isCurrent: true,
        staffDiscountPct: 30,
      },
    })
    laterEventId = laterEvent.id

    runSeed()

    const current = await prisma.event.findMany({ where: { accountId: choco.id, isCurrent: true } })
    expect(current).toHaveLength(1)
    expect(current[0].name).toBe('First event')
  }, SEED_TIMEOUT_MS * SEED_MAX_ATTEMPTS + 10_000)
})

describe('prisma client singleton', () => {
  it('survives a module reload (simulating Next.js dev hot reload)', async () => {
    const mod1 = await import('../src/lib/prisma')
    vi.resetModules()
    const mod2 = await import('../src/lib/prisma')
    expect(mod1.prisma).toBe(mod2.prisma)
  })
})
