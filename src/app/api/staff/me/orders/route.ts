import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../../lib/auth'
import { staffAuthErrorResponse } from '../../../../../lib/apiErrors'
import { accountBusinessDay } from '../../../../../lib/cairoDay'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../lib/staffOrderView'

/** The signed-in staff member's own orders for today (Cairo time), newest first. */
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug')
  if (!slug) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  let staff
  try {
    staff = await requireRole(readSessionCookie(request), slug, ORDER_TAKING_ROLES)
  } catch (error) {
    return staffAuthErrorResponse(error)
  }
  const range = await accountBusinessDay(staff.accountId)
  const orders = await prisma.order.findMany({
    // Today's orders, plus any still unpaid from an earlier day, so what a waiter owes never vanishes.
    where: { accountId: staff.accountId, createdById: staff.userId, OR: [{ placedAt: { gte: range.start, lt: range.end } }, { status: 'PLACED' }] },
    include: staffOrderInclude,
    orderBy: { placedAt: 'desc' },
  })
  return NextResponse.json({ orders: orders.map(serializeStaffOrder) })
}
