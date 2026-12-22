import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { tillStaff } from '../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'

const AUTO_CANCEL_AFTER_MS = 30 * 60 * 1000

/** The latest orders in the current event, newest first, for the cashier's list. */
export async function GET(request: Request) {
  const auth = await tillStaff(request, new URL(request.url).searchParams.get('slug'))
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  // Lazy sweep (no cron): a customer's own unpaid order nobody rang up in 30 minutes
  // auto-cancels. No staff member did it, so cancelledById is left empty.
  await prisma.order.updateMany({
    where: { accountId, status: 'PLACED', createdById: null, placedAt: { lt: new Date(Date.now() - AUTO_CANCEL_AFTER_MS) } },
    data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } },
  })

  const currentEvent = await prisma.event.findFirst({ where: { accountId, isCurrent: true } })
  if (!currentEvent) return NextResponse.json({ orders: [] })

  const orders = await prisma.order.findMany({
    where: { accountId, eventId: currentEvent.id },
    include: staffOrderInclude,
    orderBy: { placedAt: 'desc' },
    take: 50,
  })
  return NextResponse.json({ orders: orders.map(serializeStaffOrder) })
}
