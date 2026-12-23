import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../../../lib/auth'
import { readJson, staffAuthErrorResponse } from '../../../../../../lib/apiErrors'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'

/**
 * A waiter marks their own table order picked up, straight from their phone (B6) — for when
 * they showed the counter the phone screen instead of relying on the till's own hand-over,
 * because the order has not even reached the server yet, or because the laptop isn't to hand.
 * Works offline the same way every other staff action does: the client queues this and
 * retries it, this route only ever sees the eventual, real attempt.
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
    data: { collectedAt: new Date(), collectedById: userId, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId, createdById: userId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) return NextResponse.json(serializeStaffOrder(order))

  const reason = order.collectedAt
    ? 'This order has already been picked up'
    : order.status === 'CANCELLED'
      ? 'This order was cancelled'
      : 'This order changed'
  return NextResponse.json({ error: reason, order: serializeStaffOrder(order) }, { status: 409 })
}
