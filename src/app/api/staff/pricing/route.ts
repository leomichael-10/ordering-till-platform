import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../lib/auth'
import { staffAuthErrorResponse } from '../../../../lib/apiErrors'

/** The current event's staff-discount percentage, for staff screens only (C6). */
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug')
  if (!slug) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  let staff
  try {
    staff = await requireRole(readSessionCookie(request), slug, ORDER_TAKING_ROLES)
  } catch (error) {
    return staffAuthErrorResponse(error)
  }
  const event = await prisma.event.findFirst({ where: { accountId: staff.accountId, isCurrent: true } })
  return NextResponse.json({ staffDiscountPct: event?.staffDiscountPct ?? 0 })
}
