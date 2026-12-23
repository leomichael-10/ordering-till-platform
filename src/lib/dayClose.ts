import { prisma } from './prisma'

/** One order in a close-the-day list. */
export type DayOrderBrief = { id: string; code: string; totalCents: number; placedAt: string; takenBy: string | null; reason?: string }

export type PersonTotal = { userId: string; name: string; role: string; orders: number; totalCents: number }

/** D2: what a cashier or owner checks before closing a business day. */
export type DaySummary = {
  /** Cash each person took for paid orders of this day: they hand it in. */
  cashByPerson: PersonTotal[]
  expectedCents: number
  paidOrders: number
  /** Waiter orders of this day not paid to the till yet. */
  waitersOwe: PersonTotal[]
  notPaid: DayOrderBrief[]
  notHandedOver: DayOrderBrief[]
  flagged: DayOrderBrief[]
}

type Range = { start: Date; end: Date }

const include = { createdBy: { select: { id: true, displayName: true, role: true } }, paidBy: { select: { id: true, displayName: true, role: true } } } as const

/** Orders belong to the day they were taken (placedAt), never the day they arrived. */
export async function daySummary(accountId: string, range: Range): Promise<DaySummary> {
  const orders = await prisma.order.findMany({
    where: {
      accountId,
      placedAt: { gte: range.start, lt: range.end },
      status: { not: 'CANCELLED' },
    },
    include,
    orderBy: { placedAt: 'asc' },
  })

  const brief = (o: (typeof orders)[number], reason?: string): DayOrderBrief => ({
    id: o.id, code: o.code, totalCents: o.totalCents, placedAt: o.placedAt.toISOString(), takenBy: o.createdBy?.displayName ?? null,
    ...(reason ? { reason } : {}),
  })
  const addTo = (map: Map<string, PersonTotal>, user: { id: string; displayName: string; role: string }, cents: number) => {
    const entry = map.get(user.id) ?? { userId: user.id, name: user.displayName, role: user.role, orders: 0, totalCents: 0 }
    entry.orders += 1
    entry.totalCents += cents
    map.set(user.id, entry)
  }

  const cash = new Map<string, PersonTotal>()
  const owe = new Map<string, PersonTotal>()
  const summary: DaySummary = { cashByPerson: [], expectedCents: 0, paidOrders: 0, waitersOwe: [], notPaid: [], notHandedOver: [], flagged: [] }
  for (const order of orders) {
    if (order.status === 'PAID') {
      summary.paidOrders += 1
      summary.expectedCents += order.totalCents
      if (order.paidBy) addTo(cash, order.paidBy, order.totalCents)
      if (!order.collectedAt) summary.notHandedOver.push(brief(order))
    } else if (order.createdBy?.role === 'WAITER') {
      addTo(owe, order.createdBy, order.totalCents)
    } else {
      summary.notPaid.push(brief(order))
    }
    const drift = order.offlineTotalCents !== null && order.offlineTotalCents !== order.totalCents
    if (order.arrivedLate || drift) summary.flagged.push(brief(order, order.arrivedLate ? 'Arrived late' : 'Price changed while offline'))
  }
  summary.cashByPerson = [...cash.values()].sort((a, b) => b.totalCents - a.totalCents)
  summary.waitersOwe = [...owe.values()].sort((a, b) => b.totalCents - a.totalCents)
  return summary
}

/** Orders taken during a closed day but received after it was closed (D2). */
export async function arrivedAfterClosing(accountId: string, range: Range, closedAt: Date): Promise<DayOrderBrief[]> {
  const orders = await prisma.order.findMany({
    where: { accountId, placedAt: { gte: range.start, lt: range.end }, receivedAt: { gt: closedAt } },
    include,
    orderBy: { receivedAt: 'asc' },
  })
  return orders.map((o) => ({
    id: o.id, code: o.code, totalCents: o.totalCents, placedAt: o.placedAt.toISOString(), takenBy: o.createdBy?.displayName ?? null,
    reason: o.status === 'CANCELLED' ? 'Cancelled' : o.status === 'PAID' ? 'Paid' : 'Not paid',
  }))
}
