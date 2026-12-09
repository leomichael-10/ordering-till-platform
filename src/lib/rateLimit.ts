import { prisma } from './prisma'

export function getClientIp(request: Request): string {
  const header = request.headers.get('x-forwarded-for')
  if (!header) return 'unknown'
  return header.split(',')[0].trim()
}

export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean }> {
  const since = new Date(Date.now() - windowMs)
  const count = await prisma.rateLimitHit.count({ where: { key, createdAt: { gte: since } } })
  if (count >= limit) {
    return { allowed: false }
  }
  await prisma.rateLimitHit.create({ data: { key } })
  return { allowed: true }
}
