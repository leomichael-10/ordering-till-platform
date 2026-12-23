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
  const body = await readJson<{ slug?: unknown; version?: unknown; tappedByUserId?: unknown }>(request)
  if (
    typeof body?.slug !== 'string' || typeof body.version !== 'number' ||
    (body.tappedByUserId !== undefined && typeof body.tappedByUserId !== 'string')
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  let staff
  try {
    staff = await requireRole(readSessionCookie(request), body.slug, ORDER_TAKING_ROLES)
  } catch (error) {
    return staffAuthErrorResponse(error)
  }
  const { accountId, userId } = staff

  // Whoever actually tapped "picked up" (captured offline) must still be the one signed in
  // now, or this device has since signed in as someone else and the pickup is held rather
  // than credited to the wrong person (B8 review point 5, same idea as orders' B9 check).
  if (body.tappedByUserId !== undefined && body.tappedByUserId !== userId) {
    return NextResponse.json(
      { error: 'Someone else is signed in now. This pickup will send once the person who tapped it signs back in.' },
      { status: 403 }
    )
  }

  const updated = await prisma.order.updateMany({
    // A cashier may have already paid this waiter order before the waiter could tap "picked
    // up" themselves (B8 review point 4) — pickup and payment are separate facts, in any order.
    where: { id, accountId, createdById: userId, status: { in: ['PLACED', 'PAID'] }, collectedAt: null, version: body.version },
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
