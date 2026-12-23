import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { tillStaff } from '../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'

const AUTO_CANCEL_AFTER_MS = 30 * 60 * 1000

const DONE_LIMIT = 50

/**
 * The cashier's lists for the current event (C4), each with a count: To pay (customer orders
 * not paid yet), To hand over (what to prepare, oldest first), Waiters (who owes what) and Done
 * (the latest 50 handed over or cancelled). The first three are never cut off.
 */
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

  // Open orders (to pay, to hand over, owed by a waiter) come from EVERY event, so unpaid money
  // never disappears when a new event starts; Done is the current event's latest.
  const currentEvent = await prisma.event.findFirst({ where: { accountId, isCurrent: true } })
  const inEvent = { accountId }
  const doneWhere = { accountId, eventId: currentEvent?.id ?? '', OR: [{ collectedAt: { not: null } }, { status: 'CANCELLED' as const }] }

  const [toPay, toHandOver, waiterOrders, done, doneCount] = await Promise.all([
    prisma.order.findMany({
      where: { ...inEvent, createdById: null, status: { in: ['PLACED', 'CLAIMED'] } },
      include: staffOrderInclude,
      orderBy: { placedAt: 'asc' },
    }),
    prisma.order.findMany({
      where: { ...inEvent, collectedAt: null, OR: [{ status: 'PAID' }, { status: 'PLACED', createdBy: { role: 'WAITER' } }] },
      include: staffOrderInclude,
      orderBy: { placedAt: 'asc' },
    }),
    prisma.order.findMany({
      where: { ...inEvent, status: 'PLACED', createdBy: { role: 'WAITER' } },
      include: { ...staffOrderInclude, createdBy: { select: { id: true, displayName: true, role: true } } },
      orderBy: { placedAt: 'asc' },
    }),
    prisma.order.findMany({ where: doneWhere, include: staffOrderInclude, orderBy: { updatedAt: 'desc' }, take: DONE_LIMIT }),
    prisma.order.count({ where: doneWhere }),
  ])

  const byWaiter = new Map<string, { id: string; name: string; totalCents: number; orders: ReturnType<typeof serializeStaffOrder>[] }>()
  for (const order of waiterOrders) {
    const waiter = order.createdBy!
    const entry = byWaiter.get(waiter.id) ?? { id: waiter.id, name: waiter.displayName, totalCents: 0, orders: [] }
    entry.totalCents += order.totalCents
    entry.orders.push(serializeStaffOrder(order))
    byWaiter.set(waiter.id, entry)
  }

  return NextResponse.json({
    toPay: toPay.map(serializeStaffOrder),
    toHandOver: toHandOver.map(serializeStaffOrder),
    waiters: [...byWaiter.values()],
    done: done.map(serializeStaffOrder),
    currentEventId: currentEvent?.id ?? null,
    counts: { toPay: toPay.length, toHandOver: toHandOver.length, waiters: waiterOrders.length, done: doneCount },
  })
}
