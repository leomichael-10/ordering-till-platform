import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { checkRateLimit, getClientIp } from '../../../../lib/rateLimit'
import { isValidSlugFormat } from '../../../../lib/signupSlug'

export async function GET(request: Request) {
  const rateLimit = await checkRateLimit(`check-slug:${getClientIp(request)}`, 30, 60 * 1000)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const slug = new URL(request.url).searchParams.get('slug') ?? ''
  if (!isValidSlugFormat(slug)) {
    return NextResponse.json({ available: false })
  }

  const existing = await prisma.account.findUnique({ where: { slug } })
  return NextResponse.json({ available: !existing })
}
