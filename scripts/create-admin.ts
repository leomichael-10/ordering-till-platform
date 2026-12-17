/**
 * Creates or updates the cross-business admin login and links it to businesses.
 *
 *   ADMIN_USERNAME=michael ADMIN_PASSWORD='a long password' ADMIN_DISPLAY_NAME=Michael \
 *   ADMIN_SLUGS=choco,morabba3-9 npm run admin:create
 *
 * Run it with DATABASE_URL pointing at the database you want (production included). Running it
 * again with other ADMIN_SLUGS adds those businesses; it never removes a link.
 */
import argon2 from 'argon2'
import { prisma } from '../src/lib/prisma'

async function main() {
  const username = process.env.ADMIN_USERNAME?.trim()
  const password = process.env.ADMIN_PASSWORD
  const displayName = process.env.ADMIN_DISPLAY_NAME?.trim() || username
  const slugs = (process.env.ADMIN_SLUGS ?? '').split(',').map((slug) => slug.trim()).filter(Boolean)

  if (!username || !password || password.length < 8 || slugs.length === 0 || !displayName) {
    throw new Error('Set ADMIN_USERNAME, ADMIN_PASSWORD (8+ characters) and ADMIN_SLUGS (comma separated).')
  }

  const accounts = await prisma.account.findMany({ where: { slug: { in: slugs } } })
  const missing = slugs.filter((slug) => !accounts.some((account) => account.slug === slug))
  if (missing.length > 0) throw new Error(`No business with slug: ${missing.join(', ')}`)

  const passwordHash = await argon2.hash(password)
  const admin = await prisma.platformAdmin.upsert({
    where: { username },
    update: { passwordHash, displayName, active: true },
    create: { username, passwordHash, displayName },
  })
  for (const account of accounts) {
    await prisma.platformAdminAccount.upsert({
      where: { adminId_accountId: { adminId: admin.id, accountId: account.id } },
      update: {},
      create: { adminId: admin.id, accountId: account.id },
    })
  }
  console.log(`Admin "${username}" can now see: ${accounts.map((account) => account.name).join(', ')}`)
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
