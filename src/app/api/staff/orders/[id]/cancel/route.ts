import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../../../lib/auth'
import { readJson, staffAuthErrorResponse } from '../../../../../../lib/apiErrors'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'

/**
 * A waiter cancels their own table order, but only while it is still unpaid and not yet
 * picked up. Once it is paid or handed over, only the cashier/owner's void can undo it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown; version?: unknown }>(request)
  if (typeof body?.slug !== 'string' || typeof body.version !== 'number') {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  let staff
  try {
    staff = await requireRole(readSessionCookie(request), body.slug, ORDER_TAKING_ROLES)
  } catch (error) {
    return staffAuthErrorResponse(error)
  }
  const { accountId, userId } = staff

  const updated = await prisma.order.updateMany({
    where: { id, accountId, createdById: userId, status: 'PLACED', collectedAt: null, version: body.version },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: userId, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId, createdById: userId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) return NextResponse.json(serializeStaffOrder(order))

  const reason = order.collectedAt ? 'This order has already been picked up' : 'This order can no longer be cancelled'
  return NextResponse.json({ error: reason, order: serializeStaffOrder(order) }, { status: 409 })
}
