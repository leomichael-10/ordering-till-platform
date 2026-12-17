import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'

/** The cashier has scanned the QR and handed the drinks over. Works once per order. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId } = auth.staff

  const updated = await prisma.order.updateMany({
    where: { id, accountId, status: 'PAID', collectedAt: null },
    data: { collectedAt: new Date(), collectedById: userId, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) return NextResponse.json(serializeStaffOrder(order))

  const reason = order.status !== 'PAID' ? 'This order has not been paid' : 'This order was already handed over'
  return NextResponse.json({ error: reason, order: serializeStaffOrder(order) }, { status: 409 })
}
