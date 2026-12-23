// B12: the server Playwright tests run against. A fresh throwaway embedded Postgres (its own
// port and folder, so it never collides with `npm test`), migrated and seeded, then the
// production build (`next build` first) served on port 3100. Never touches Neon.
import 'dotenv/config'
import { execSync, spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import path from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'
import { E2E_DATABASE_URL, E2E_DB_PORT, E2E_PORT } from './config'

const dataDir = path.resolve(process.cwd(), '.test-db/e2e')

async function main() {
  rmSync(dataDir, { recursive: true, force: true })
  const pg = new EmbeddedPostgres({ databaseDir: dataDir, port: E2E_DB_PORT, user: 'postgres', password: 'postgres', persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {} })
  await pg.initialise()
  await pg.start()
  await pg.createDatabase('casheir_e2e')

  const env = { ...process.env, DATABASE_URL: E2E_DATABASE_URL, DIRECT_URL: E2E_DATABASE_URL }
  execSync('npx prisma migrate deploy', { env, stdio: 'pipe' })
  execSync('npx tsx prisma/seed.ts', { env: { ...env, ALLOW_SEED: '1' }, stdio: 'pipe' })
  // Test database only: skip the first-sign-in password change so tests sign in straight away.
  execSync('npx tsx e2e/clearPasswordChange.ts', { env, stdio: 'pipe' })

  const next = spawn(process.execPath, [path.resolve('node_modules/next/dist/bin/next'), 'start', '-p', String(E2E_PORT)], { env, stdio: 'inherit' })
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    next.kill()
    await pg.stop().catch(() => {})
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  process.on('SIGHUP', stop)
  next.on('exit', stop)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
