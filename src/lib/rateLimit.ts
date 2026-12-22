import { prisma } from './prisma'

export const RATE_LIMIT_BROWSER_COOKIE_NAME = 'rl_id'

const CLEANUP_AGE_MS = 24 * 60 * 60 * 1000
// Not run on every request (no cron in this project): a small fraction of allowed requests
// clears out hits old enough that no window could still be counting them.
const CLEANUP_PROBABILITY = 0.01

export function getClientIp(request: Request): string {
  const header = request.headers.get('x-forwarded-for')
  if (!header) return 'unknown'
  return header.split(',')[0].trim()
}

export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return undefined
}

export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean }> {
  const since = new Date(Date.now() - windowMs)
  const count = await prisma.rateLimitHit.count({ where: { key, createdAt: { gte: since } } })
  if (count >= limit) {
    return { allowed: false }
  }
  await prisma.rateLimitHit.create({ data: { key } })
  if (Math.random() < CLEANUP_PROBABILITY) {
    await prisma.rateLimitHit.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - CLEANUP_AGE_MS) } } })
  }
  return { allowed: true }
}
