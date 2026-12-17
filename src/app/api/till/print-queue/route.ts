import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { tillStaff } from '../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'

/** Paid orders in the current event that no till has printed yet, oldest first. */
export async function GET(request: Request) {
  const auth = await tillStaff(request, new URL(request.url).searchParams.get('slug'))
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const currentEvent = await prisma.event.findFirst({ where: { accountId, isCurrent: true } })
  if (!currentEvent) return NextResponse.json({ orders: [] })

  const orders = await prisma.order.findMany({
    where: { accountId, eventId: currentEvent.id, status: 'PAID', printedAt: null },
    include: staffOrderInclude,
    orderBy: { paidAt: 'asc' },
    take: 20,
  })
  return NextResponse.json({ orders: orders.map(serializeStaffOrder) })
}
