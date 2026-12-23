// E7: the build. `prisma migrate deploy` runs only when shouldMigrate() allows it.
import { execSync } from 'node:child_process'
import { shouldMigrate } from './shouldMigrate.mjs'

const run = (command) => execSync(command, { stdio: 'inherit' })

run('npx prisma generate')
const decision = shouldMigrate(process.env)
console.log(`[build] prisma migrate deploy: ${decision.migrate ? 'yes' : 'no'} (${decision.reason})`)
if (decision.migrate) run('npx prisma migrate deploy')
run('npx next build')
