import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'

/**
 * The cashier takes cash for several of a waiter's unpaid table orders at once (or all of
 * them, when `orderIds` is left out). One atomic update: an order can only ever go
 * PLACED -> PAID once, so a retry with the same ids simply pays nothing a second time.
 */
export async function POST(request: Request, { params }: { params: Promise<{ waiterId: string }> }) {
  const { waiterId } = await params
  const body = await readJson<{ slug?: unknown; orderIds?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId } = auth.staff

  if (body?.orderIds !== undefined && (!Array.isArray(body.orderIds) || !body.orderIds.every((id) => typeof id === 'string'))) {
    return NextResponse.json({ error: 'orderIds must be an array of strings' }, { status: 400 })
  }
  const orderIds = body?.orderIds as string[] | undefined

  const waiter = await prisma.user.findFirst({ where: { id: waiterId, accountId, role: 'WAITER' } })
  if (!waiter) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const toPay = await prisma.order.findMany({
    where: { accountId, createdById: waiterId, status: 'PLACED', ...(orderIds ? { id: { in: orderIds } } : {}) },
    select: { id: true },
  })
  const ids = toPay.map((o) => o.id)

  if (ids.length > 0) {
    await prisma.order.updateMany({
      where: { id: { in: ids }, accountId, createdById: waiterId, status: 'PLACED' },
      data: { status: 'PAID', paidAt: new Date(), paidById: userId, version: { increment: 1 } },
    })
  }

  const paid = await prisma.order.findMany({ where: { id: { in: ids } }, include: staffOrderInclude })
  const totalCents = paid.reduce((sum, order) => sum + order.totalCents, 0)
  return NextResponse.json({ paid: paid.map(serializeStaffOrder), totalCents })
}
