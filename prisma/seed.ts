import argon2 from 'argon2'
import { prisma } from '../src/lib/prisma'

type MenuItemFixture = { name: string; priceCents: number }

type AccountFixture = {
  name: string
  slug: string
  // CH matches the generic defaultCodePrefix(slug) rule; M9 does not (that rule would give
  // "MO") — it matches the spec's own running example for this account, see codePrefix.ts
  // and migration 20261208233812_add_menu_item_archived_and_account_code_prefix.
  codePrefix: string
  owner: { username: string; displayName: string; password: string }
  cashier: { username: string; displayName: string; password: string }
  menuItems: MenuItemFixture[]
}

const ACCOUNTS: AccountFixture[] = [
  {
    name: 'Choco',
    slug: 'choco',
    codePrefix: 'CH',
    owner: { username: 'owner', displayName: 'Choco Owner', password: 'ChocoOwner123' },
    cashier: { username: 'omar', displayName: 'Omar', password: 'ChocoCashier123' },
    menuItems: [
      { name: 'Hot Chocolate', priceCents: 4500 },
      { name: 'Iced Mocha', priceCents: 5500 },
      { name: 'Caramel Latte', priceCents: 5000 },
      { name: 'Americano', priceCents: 3500 },
      { name: 'Chai Latte', priceCents: 4000 },
      { name: 'Cappuccino', priceCents: 4500 },
    ],
  },
  {
    name: 'Morabba3-9',
    slug: 'morabba3-9',
    codePrefix: 'M9',
    owner: { username: 'owner', displayName: 'Morabba3-9 Owner', password: 'Morabba3Owner123' },
    cashier: { username: 'ahmed', displayName: 'Ahmed', password: 'Morabba3Cashier123' },
    menuItems: [
      { name: 'Apricot Juice', priceCents: 3500 },
      { name: 'Rose Lemonade', priceCents: 3000 },
      { name: 'Hibiscus Tea', priceCents: 3000 },
      { name: 'Mint Lemonade', priceCents: 3500 },
      { name: 'Guava Juice', priceCents: 4000 },
      { name: 'Tamarind Drink', priceCents: 3000 },
    ],
  },
]

async function seedAccount(fixture: AccountFixture) {
  const account = await prisma.account.upsert({
    where: { slug: fixture.slug },
    update: { name: fixture.name, currency: 'EGP', staffDiscountPct: 30, codePrefix: fixture.codePrefix },
    create: { name: fixture.name, slug: fixture.slug, codePrefix: fixture.codePrefix },
  })

  const ownerPasswordHash = await argon2.hash(fixture.owner.password)
  await prisma.user.upsert({
    where: { accountId_username: { accountId: account.id, username: fixture.owner.username } },
    update: {
      displayName: fixture.owner.displayName,
      passwordHash: ownerPasswordHash,
      role: 'OWNER',
      active: true,
      mustChangePassword: false,
    },
    create: {
      accountId: account.id,
      username: fixture.owner.username,
      displayName: fixture.owner.displayName,
      passwordHash: ownerPasswordHash,
      role: 'OWNER',
      mustChangePassword: false,
    },
  })

  const cashierPasswordHash = await argon2.hash(fixture.cashier.password)
  await prisma.user.upsert({
    where: { accountId_username: { accountId: account.id, username: fixture.cashier.username } },
    update: {
      displayName: fixture.cashier.displayName,
      passwordHash: cashierPasswordHash,
      role: 'CASHIER',
      active: true,
      mustChangePassword: true,
    },
    create: {
      accountId: account.id,
      username: fixture.cashier.username,
      displayName: fixture.cashier.displayName,
      passwordHash: cashierPasswordHash,
      role: 'CASHIER',
      mustChangePassword: true,
    },
  })

  await prisma.event.updateMany({
    where: { accountId: account.id, name: { not: 'First event' }, isCurrent: true },
    data: { isCurrent: false },
  })

  const existingEvent = await prisma.event.findFirst({
    where: { accountId: account.id, name: 'First event' },
  })
  if (existingEvent) {
    await prisma.event.update({
      where: { id: existingEvent.id },
      data: { isCurrent: true, orderingOpen: true, staffDiscountPct: 30 },
    })
  } else {
    await prisma.event.create({
      data: {
        accountId: account.id,
        name: 'First event',
        isCurrent: true,
        orderingOpen: true,
        staffDiscountPct: 30,
      },
    })
  }

  for (const [index, item] of fixture.menuItems.entries()) {
    const existingItem = await prisma.menuItem.findFirst({
      where: { accountId: account.id, name: item.name },
    })
    if (existingItem) {
      await prisma.menuItem.update({
        where: { id: existingItem.id },
        data: { priceCents: item.priceCents, sortOrder: index },
      })
    } else {
      await prisma.menuItem.create({
        data: {
          accountId: account.id,
          name: item.name,
          priceCents: item.priceCents,
          sortOrder: index,
        },
      })
    }
  }

  return account
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run the seed script with NODE_ENV=production.')
  }
  for (const fixture of ACCOUNTS) {
    const account = await seedAccount(fixture)
    console.log(`seeded account: ${account.name} (${account.slug})`)
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
