import { describe, it, expect } from 'vitest'
import { shouldMigrate } from '../scripts/shouldMigrate.mjs'

describe('shouldMigrate (E7)', () => {
  it('migrates a production build', () => {
    expect(shouldMigrate({ VERCEL_ENV: 'production' }).migrate).toBe(true)
  })
  it('never migrates a preview that shares a database', () => {
    expect(shouldMigrate({ VERCEL_ENV: 'preview', DATABASE_URL: 'postgresql://x@ep-shared.neon.tech/db' }).migrate).toBe(false)
  })
  it('migrates a preview with its own configured database', () => {
    expect(shouldMigrate({ VERCEL_ENV: 'preview', MIGRATE_ON_PREVIEW: '1', DATABASE_URL: 'postgresql://x@ep-preview.neon.tech/db' }).migrate).toBe(true)
  })
  it("refuses a preview whose database is production's, even with the flag", () => {
    expect(
      shouldMigrate({ VERCEL_ENV: 'preview', MIGRATE_ON_PREVIEW: '1', PRODUCTION_DB_ENDPOINT: 'ep-prod', DATABASE_URL: 'postgresql://x@ep-prod.neon.tech/db' }).migrate
    ).toBe(false)
  })
  it('never migrates a local or development build', () => {
    expect(shouldMigrate({}).migrate).toBe(false)
    expect(shouldMigrate({ VERCEL_ENV: 'development' }).migrate).toBe(false)
  })
})
