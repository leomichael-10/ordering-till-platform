/**
 * E7: whether this build may run `prisma migrate deploy`.
 * - Production builds: yes.
 * - Preview builds: only with MIGRATE_ON_PREVIEW=1, which is set only next to a preview's own
 *   DATABASE_URL, and never when that URL is the production database (PRODUCTION_DB_ENDPOINT).
 * - Anything else (local, development): no.
 * Returns a reason so the build log says why. Never prints the URL itself.
 */
export function shouldMigrate(env) {
  if (env.VERCEL_ENV === 'production') return { migrate: true, reason: 'production build' }
  if (env.VERCEL_ENV === 'preview') {
    if (env.MIGRATE_ON_PREVIEW !== '1') return { migrate: false, reason: 'preview without its own database (MIGRATE_ON_PREVIEW is not 1)' }
    if (env.PRODUCTION_DB_ENDPOINT && (env.DATABASE_URL ?? '').includes(env.PRODUCTION_DB_ENDPOINT)) {
      return { migrate: false, reason: 'preview DATABASE_URL points at the production database; refusing to migrate' }
    }
    return { migrate: true, reason: 'preview with its own database' }
  }
  return { migrate: false, reason: `not a Vercel production or preview build (VERCEL_ENV=${env.VERCEL_ENV ?? 'unset'})` }
}
