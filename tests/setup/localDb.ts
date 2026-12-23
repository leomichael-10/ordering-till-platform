import { execSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import path from 'node:path'
import EmbeddedPostgres from 'embedded-postgres'

// A fresh throwaway Postgres per `npm test` run: no shared dev branch, no leftover rows from an
// earlier run, and no network round trips. `npm run test:neon` skips this and uses .env as before.
const PORT = 54329
const DATABASE = 'casheir_test'
const dataDir = path.resolve(process.cwd(), '.test-db/data')

let pg: EmbeddedPostgres | undefined

export async function setup() {
  rmSync(dataDir, { recursive: true, force: true })
  pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port: PORT,
    user: 'postgres',
    password: 'postgres',
    persistent: false,
    // UTF-8 whatever the Windows locale is, so Arabic names can be stored.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => {},
  })
  await pg.initialise()
  await pg.start()
  await pg.createDatabase(DATABASE)

  const url = `postgresql://postgres:postgres@localhost:${PORT}/${DATABASE}`
  process.env.DATABASE_URL = url
  process.env.DIRECT_URL = url

  const env = { ...process.env, ALLOW_SEED: '1' }
  execSync('npx prisma migrate deploy', { env, stdio: 'pipe' })
  execSync('npx tsx prisma/seed.ts', { env, stdio: 'pipe' })
}

export async function teardown() {
  await pg?.stop()
}
