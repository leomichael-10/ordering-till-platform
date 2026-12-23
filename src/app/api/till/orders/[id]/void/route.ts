import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'

const MAX_REASON_LENGTH = 500

/**
 * Voids an order: it becomes CANCELLED with who, when and why, instead of being edited. A
 * cashier or owner can void before hand-over; once the customer has collected it, only the
 * owner still can. C10: a reason is required for a paid order, optional for an unpaid one.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown; version?: unknown; reason?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId, role } = auth.staff

  const reason = typeof body?.reason === 'string' ? body.reason.trim() : ''
  if (!Number.isInteger(body?.version) || (body?.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') || reason.length > MAX_REASON_LENGTH) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const current = await prisma.order.findFirst({ where: { id, accountId }, select: { status: true, version: true } })
  if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (current.status === 'PAID' && current.version === body!.version && reason.length === 0) {
    return NextResponse.json({ error: 'A reason is required to void a paid order.' }, { status: 400 })
  }

  const updated = await prisma.order.updateMany({
    where: {
      id,
      accountId,
      // If it was paid after the check above, its version changed and this matches nothing (409).
      status: { not: 'CANCELLED' },
      version: body!.version as number,
      ...(role === 'OWNER' ? {} : { collectedAt: null }),
    },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: userId, cancelReason: reason || null, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) {
    // Already printed once: the old ticket no longer matches, so queue a CANCELLED reprint.
    if (order.printedAt) {
      await prisma.order.update({ where: { id }, data: { reprintReason: 'CANCELLED' } })
    }
    return NextResponse.json(serializeStaffOrder(order))
  }

  const reasonMessage =
    order.status === 'CANCELLED'
      ? 'This order is already cancelled'
      : role !== 'OWNER' && order.collectedAt
        ? 'Only the owner can void an order already handed over'
        : 'This order changed'
  return NextResponse.json({ error: reasonMessage, order: serializeStaffOrder(order) }, { status: 409 })
}
