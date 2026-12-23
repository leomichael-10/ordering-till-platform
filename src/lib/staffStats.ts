import type { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import type { StaffRole } from './session'

export type StatsPeriod = { kind: 'day'; start: Date; end: Date } | { kind: 'event'; eventId: string }

export type StaffStat = {
  userId: string
  displayName: string
  username: string
  role: StaffRole
  active: boolean
  /** PAID orders this person rang up (waiter at a table, cashier at the counter). */
  ordersTaken: number
  salesCents: number
  /** The part of the above that had the staff discount on. Kept apart for a future target rule. */
  discountedOrders: number
  discountedSalesCents: number
  /** Orders this person handed over after scanning the QR (cashiers). */
  handedOver: number
  /**
   * This person's currently-unpaid table orders (a waiter), right now — not scoped to the day
   * or event, since it is cash still owed, not a historical figure. Never "money taken".
   */
  owedOrders: number
  owedCents: number
}

export type BusinessStats = {
  ordersPaid: number
  salesCents: number
  /** PAID orders the customer placed on their own phone, with no staff member on them. */
  selfServiceOrders: number
  selfServiceSalesCents: number
  waitingForHandOver: number
  /** Orders that sat offline and had a price or availability drift by the time they reached
   *  the server (B5) — flagged for the cashier (on the order itself) and the owner (here). */
  flaggedOrders: number
  staff: StaffStat[]
}

function paidWhere(accountId: string, period: StatsPeriod): Prisma.OrderWhereInput {
  return period.kind === 'day'
    ? { accountId, status: 'PAID', paidAt: { gte: period.start, lt: period.end } }
    : { accountId, status: 'PAID', eventId: period.eventId }
}

/** Every order of the period regardless of status, by when it was taken — unlike `paidWhere`,
 *  which only ever matches a paid order and so would miss a flagged order still unpaid. */
function takenWhere(accountId: string, period: StatsPeriod): Prisma.OrderWhereInput {
  return period.kind === 'day'
    ? { accountId, placedAt: { gte: period.start, lt: period.end } }
    : { accountId, eventId: period.eventId }
}

/**
 * Sales per staff member for one business over a Cairo day or one event. This is the one place
 * the numbers are counted, so the admin dashboard, the waiter's own progress line and any future
 * daily target all agree.
 */
export async function businessStats(accountId: string, period: StatsPeriod): Promise<BusinessStats> {
  const where = paidWhere(accountId, period)

  const [all, byStaff, byStaffDiscounted, selfService, handOvers, waiting, owedByStaff, users, flaggedCandidates] = await Promise.all([
    prisma.order.aggregate({ where, _count: { _all: true }, _sum: { totalCents: true } }),
    prisma.order.groupBy({ by: ['createdById'], where: { ...where, createdById: { not: null } }, _count: { _all: true }, _sum: { totalCents: true } }),
    prisma.order.groupBy({ by: ['createdById'], where: { ...where, createdById: { not: null }, staffDiscount: true }, _count: { _all: true }, _sum: { totalCents: true } }),
    prisma.order.aggregate({ where: { ...where, createdById: null }, _count: { _all: true }, _sum: { totalCents: true } }),
    prisma.order.groupBy({
      by: ['collectedById'],
      // D4: a voided order is not a hand-over, even if it was handed over before the void.
      where: period.kind === 'day'
        ? { accountId, status: { not: 'CANCELLED' }, collectedById: { not: null }, collectedAt: { gte: period.start, lt: period.end } }
        : { accountId, status: { not: 'CANCELLED' }, collectedById: { not: null }, eventId: period.eventId },
      _count: { _all: true },
    }),
    prisma.order.count({ where: { ...where, collectedAt: null } }),
    prisma.order.groupBy({
      by: ['createdById'],
      where: { accountId, status: 'PLACED', createdById: { not: null } },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
    prisma.user.findMany({
      where: { accountId },
      select: { id: true, displayName: true, username: true, role: true, active: true },
      orderBy: [{ role: 'asc' }, { displayName: 'asc' }],
    }),
    prisma.order.findMany({
      where: { ...takenWhere(accountId, period), offlineTotalCents: { not: null } },
      select: { offlineTotalCents: true, totalCents: true },
    }),
  ])
  const flaggedOrders = flaggedCandidates.filter((order) => order.offlineTotalCents !== order.totalCents).length

  const taken = new Map(byStaff.map((row) => [row.createdById, row]))
  const discounted = new Map(byStaffDiscounted.map((row) => [row.createdById, row]))
  const handed = new Map(handOvers.map((row) => [row.collectedById, row._count._all]))
  const owed = new Map(owedByStaff.map((row) => [row.createdById, row]))

  const staff: StaffStat[] = users
    .map((user) => ({
      userId: user.id,
      displayName: user.displayName,
      username: user.username,
      role: user.role,
      active: user.active,
      ordersTaken: taken.get(user.id)?._count._all ?? 0,
      salesCents: taken.get(user.id)?._sum.totalCents ?? 0,
      discountedOrders: discounted.get(user.id)?._count._all ?? 0,
      discountedSalesCents: discounted.get(user.id)?._sum.totalCents ?? 0,
      handedOver: handed.get(user.id) ?? 0,
      owedOrders: owed.get(user.id)?._count._all ?? 0,
      owedCents: owed.get(user.id)?._sum.totalCents ?? 0,
    }))
    // Hide deactivated people and setup-only owners unless they did something in this period.
    .filter((row) => (row.active && row.role !== 'OWNER') || row.ordersTaken > 0 || row.handedOver > 0 || row.owedOrders > 0)
    .sort((a, b) => b.salesCents - a.salesCents || a.displayName.localeCompare(b.displayName))

  return {
    ordersPaid: all._count._all,
    salesCents: all._sum.totalCents ?? 0,
    selfServiceOrders: selfService._count._all,
    selfServiceSalesCents: selfService._sum.totalCents ?? 0,
    waitingForHandOver: waiting,
    flaggedOrders,
    staff,
  }
}

/** One person's own numbers for today, for the progress line on the waiter screen. */
export async function myDayStats(accountId: string, userId: string, range: { start: Date; end: Date }) {
  const [result, owed] = await Promise.all([
    prisma.order.aggregate({
      where: { accountId, createdById: userId, status: 'PAID', paidAt: { gte: range.start, lt: range.end } },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
    // Account-wide "right now", like StaffStat.owedOrders/owedCents above — not scoped to the day.
    prisma.order.aggregate({
      where: { accountId, createdById: userId, status: 'PLACED' },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
  ])
  return {
    ordersTaken: result._count._all,
    salesCents: result._sum.totalCents ?? 0,
    owedOrders: owed._count._all,
    owedCents: owed._sum.totalCents ?? 0,
  }
}
