import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'
import { computeTotals } from '../../../../../../lib/totals'

/**
 * Takes cash for an order a customer placed on their own phone. Only for unpaid orders, and
 * only at the version the cashier is looking at, so it can never be charged twice. (Waiter and
 * counter orders are already PAID when they are created.)
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown; version?: unknown; tappedByUserId?: unknown; expectedTotalCents?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId } = auth.staff
  if (
    !Number.isInteger(body?.version) ||
    (body?.tappedByUserId !== undefined && typeof body.tappedByUserId !== 'string') ||
    (body?.expectedTotalCents !== undefined && !Number.isInteger(body.expectedTotalCents))
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  // Whoever actually tapped Paid (captured offline) must still be the one signed in now, or
  // this device has since signed in as someone else and the payment is held rather than
  // credited to the wrong cashier (B8 review point 5, same idea as orders' B9 check).
  if (body!.tappedByUserId !== undefined && body!.tappedByUserId !== userId) {
    return NextResponse.json(
      { error: 'Someone else is signed in now. This payment will send once the person who tapped it signs back in.' },
      { status: 403 }
    )
  }

  // Totals are recomputed from the lines at the moment of payment (C5); any edit since this read
  // bumps the version, so the guarded update below can never charge lines it did not see.
  const current = await prisma.order.findFirst({ where: { id, accountId }, include: { lines: true } })
  const totals = current ? computeTotals(current.lines, current.staffDiscount, current.discountPct) : null

  // Exact cash (C6): never take money for a total the cashier was not shown.
  if (current && totals && body!.expectedTotalCents !== undefined && totals.totalCents !== body!.expectedTotalCents) {
    const order = await prisma.order.findFirstOrThrow({ where: { id, accountId }, include: staffOrderInclude })
    return NextResponse.json(
      { error: 'The total changed. Nothing was charged — check the new total.', order: { ...serializeStaffOrder(order), ...totals } },
      { status: 409 }
    )
  }

  const updated = await prisma.order.updateMany({
    where: { id, accountId, status: { in: ['PLACED', 'CLAIMED'] }, version: body!.version as number },
    data: { ...(totals ?? {}), status: 'PAID', paidAt: new Date(), paidById: userId, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) return NextResponse.json(serializeStaffOrder(order))
  return NextResponse.json({ error: 'This order changed or is already paid', order: serializeStaffOrder(order) }, { status: 409 })
}
