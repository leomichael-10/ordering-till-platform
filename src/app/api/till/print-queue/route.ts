import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { tillStaff } from '../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'

/**
 * Orders (from any event) waiting for a first print or a reprint, oldest first: a paid
 * order (customer or counter), a waiter's table order the moment it arrives (unpaid), or any
 * order already printed once whose ticket no longer matches (reprintReason set).
 */
export async function GET(request: Request) {
  const auth = await tillStaff(request, new URL(request.url).searchParams.get('slug'))
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const orders = await prisma.order.findMany({
    where: {
      // Every event: a ticket still owed from an older event must print too.
      accountId,
      OR: [
        // An order already picked up has nothing left for a ticket to say, and a late-arriving
        // one needs a staff decision (Print or Already made) instead of printing itself (B7).
        { status: 'PAID', printedAt: null, collectedAt: null, arrivedLate: false },
        { status: 'PLACED', createdBy: { role: 'WAITER' }, printedAt: null, collectedAt: null, arrivedLate: false },
        { reprintReason: { not: null } },
      ],
    },
    include: staffOrderInclude,
    orderBy: { placedAt: 'asc' },
    take: 20,
  })
  return NextResponse.json({ orders: orders.map(serializeStaffOrder) })
}
