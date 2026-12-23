const POOLER_SUFFIX = '-pooler'

function endpointIdFromUrl(rawUrl: string): string {
  const firstLabel = new URL(rawUrl).hostname.split('.')[0]
  return firstLabel.endsWith(POOLER_SUFFIX) ? firstLabel.slice(0, -POOLER_SUFFIX.length) : firstLabel
}

function isLocalUrl(rawUrl: string): boolean {
  const hostname = new URL(rawUrl).hostname
  return hostname === 'localhost' || hostname === '127.0.0.1'
}

/**
 * Refuses to run before any database connection is made unless DATABASE_URL and DIRECT_URL
 * both point at the Neon endpoint named by DEV_DB_ENDPOINT. Without this, a .env still
 * pointing at the wrong endpoint can seed or test against production by mistake.
 */
export function assertDevDatabase(env: NodeJS.ProcessEnv = process.env): void {
  const devEndpoint = env.DEV_DB_ENDPOINT
  if (!devEndpoint) {
    throw new Error('Refusing to run: DEV_DB_ENDPOINT is not set. See .env.example.')
  }

  const databaseUrl = env.DATABASE_URL
  const directUrl = env.DIRECT_URL
  if (!databaseUrl || !directUrl) {
    throw new Error('Refusing to run: DATABASE_URL and DIRECT_URL must both be set.')
  }

  // The local embedded test database (npm test) is never production.
  if (isLocalUrl(databaseUrl) && isLocalUrl(directUrl)) return

  const databaseEndpoint = endpointIdFromUrl(databaseUrl)
  const directEndpoint = endpointIdFromUrl(directUrl)
  if (databaseEndpoint !== devEndpoint || directEndpoint !== devEndpoint) {
    throw new Error(
      `Refusing to run: DATABASE_URL endpoint "${databaseEndpoint}" and DIRECT_URL endpoint "${directEndpoint}" must both match DEV_DB_ENDPOINT "${devEndpoint}".`
    )
  }
}
