import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'

/**
 * Picks up the drinks: scanning the QR, or a waiter coming to the counter. Works once per
 * order. A customer's own order must be paid first; a waiter's table order can be picked up
 * before it is paid (pickup and payment are separate facts, in either order).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown; tappedByUserId?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId } = auth.staff
  if (body?.tappedByUserId !== undefined && typeof body.tappedByUserId !== 'string') {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  // Whoever actually tapped Hand over (captured offline) must still be the one signed in now,
  // or this device has since signed in as someone else and the hand-over is held rather than
  // credited to the wrong cashier (B8 review point 5, same idea as orders' B9 check).
  if (body!.tappedByUserId !== undefined && body!.tappedByUserId !== userId) {
    return NextResponse.json(
      { error: 'Someone else is signed in now. This hand-over will send once the person who tapped it signs back in.' },
      { status: 403 }
    )
  }

  const updated = await prisma.order.updateMany({
    where: {
      id,
      accountId,
      collectedAt: null,
      OR: [{ status: 'PAID' }, { status: 'PLACED', createdBy: { role: 'WAITER' } }],
    },
    data: { collectedAt: new Date(), collectedById: userId, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) return NextResponse.json(serializeStaffOrder(order))

  const reason = order.collectedAt ? 'This order was already handed over' : 'This order has not been paid'
  return NextResponse.json({ error: reason, order: serializeStaffOrder(order) }, { status: 409 })
}
