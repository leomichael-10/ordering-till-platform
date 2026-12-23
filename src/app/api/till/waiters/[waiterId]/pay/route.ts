import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../lib/staffOrderView'
import { computeTotals } from '../../../../../../lib/totals'

/**
 * The cashier takes cash for several of a waiter's unpaid table orders at once (or all of
 * them, when `orderIds` is left out). One atomic update: an order can only ever go
 * PLACED -> PAID once, so a retry with the same ids simply pays nothing a second time.
 */
export async function POST(request: Request, { params }: { params: Promise<{ waiterId: string }> }) {
  const { waiterId } = await params
  const body = await readJson<{ slug?: unknown; orderIds?: unknown; orders?: unknown; expectedTotalCents?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId } = auth.staff

  if (body?.orderIds !== undefined && (!Array.isArray(body.orderIds) || !body.orderIds.every((id) => typeof id === 'string'))) {
    return NextResponse.json({ error: 'orderIds must be an array of strings' }, { status: 400 })
  }
  const orderIds = body?.orderIds as string[] | undefined

  const waiter = await prisma.user.findFirst({ where: { id: waiterId, accountId, role: 'WAITER' } })
  if (!waiter) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (body?.orders !== undefined) return payExact(body.orders, body.expectedTotalCents, accountId, waiterId, userId)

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

class Changed extends Error {}

/**
 * Exact group payment (fix 2): the till sends each selected order's version and the total it
 * showed. If any order changed, is no longer this waiter's unpaid order, or the recomputed total
 * differs, nothing is saved and the waiter's current unpaid orders and total come back.
 */
async function payExact(rawOrders: unknown, expectedTotalCents: unknown, accountId: string, waiterId: string, userId: string) {
  const valid =
    Array.isArray(rawOrders) &&
    rawOrders.length > 0 &&
    rawOrders.every((o) => typeof o?.id === 'string' && Number.isInteger(o?.version)) &&
    Number.isInteger(expectedTotalCents)
  if (!valid) return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  const wanted = rawOrders as { id: string; version: number }[]

  try {
    const paid = await prisma.$transaction(async (tx) => {
      const rows = await tx.order.findMany({
        where: { id: { in: wanted.map((o) => o.id) }, accountId, createdById: waiterId, status: 'PLACED' },
        include: { lines: true },
      })
      if (rows.length !== wanted.length) throw new Changed()
      const totals = new Map(rows.map((row) => [row.id, computeTotals(row.lines, row.staffDiscount, row.discountPct)]))
      const sum = [...totals.values()].reduce((n, t) => n + t.totalCents, 0)
      if (sum !== expectedTotalCents) throw new Changed()
      const now = new Date()
      for (const o of wanted) {
        const updated = await tx.order.updateMany({
          where: { id: o.id, accountId, createdById: waiterId, status: 'PLACED', version: o.version },
          data: { ...totals.get(o.id)!, status: 'PAID', paidAt: now, paidById: userId, version: { increment: 1 } },
        })
        if (updated.count !== 1) throw new Changed()
      }
      return tx.order.findMany({ where: { id: { in: wanted.map((o) => o.id) } }, include: staffOrderInclude })
    })
    return NextResponse.json({ paid: paid.map(serializeStaffOrder), totalCents: paid.reduce((n, o) => n + o.totalCents, 0) })
  } catch (error) {
    if (!(error instanceof Changed)) throw error
    const owed = await prisma.order.findMany({
      where: { accountId, createdById: waiterId, status: 'PLACED' },
      include: staffOrderInclude,
      orderBy: { placedAt: 'asc' },
    })
    return NextResponse.json(
      {
        error: 'Something changed. Nothing was charged — check the new total.',
        orders: owed.map(serializeStaffOrder),
        totalCents: owed.reduce((n, o) => n + o.totalCents, 0),
      },
      { status: 409 }
    )
  }
}
