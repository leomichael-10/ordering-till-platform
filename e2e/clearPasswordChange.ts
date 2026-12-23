import { PrismaClient } from '@prisma/client'
import { assertDevDatabase } from '../src/lib/devDbGuard'

async function main() {
  assertDevDatabase()
  const prisma = new PrismaClient()
  await prisma.user.updateMany({ data: { mustChangePassword: false } })
  await prisma.$disconnect()
}
main()
