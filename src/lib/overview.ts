import { prisma } from './prisma'
import type { AdminContext } from './adminSession'
import { accountBusinessDay, businessDayRange } from './cairoDay'
import { businessStats, type BusinessStats } from './staffStats'

export type OverviewPeriod = 'today' | 'event'

export type BusinessOverview = {
  id: string
  name: string
  slug: string
  currency: string
  currentEvent: { id: string; name: string; orderingOpen: boolean } | null
  stats: BusinessStats
}

/** Every business linked to the admin, side by side, for each one's business day (D1) or current event. */
export async function adminOverview(admin: AdminContext, period: OverviewPeriod) {
  const day = businessDayRange()
  const businesses: BusinessOverview[] = []
  for (const account of admin.accounts) {
    const currentEvent = await prisma.event.findFirst({
      where: { accountId: account.id, isCurrent: true },
      select: { id: true, name: true, orderingOpen: true },
    })
    const stats =
      period === 'event'
        ? currentEvent
          ? await businessStats(account.id, { kind: 'event', eventId: currentEvent.id })
          : await businessStats(account.id, { kind: 'event', eventId: '__none__' })
        : await businessStats(account.id, await accountBusinessDay(account.id).then((d) => ({ kind: 'day' as const, start: d.start, end: d.end })))
    businesses.push({ ...account, currentEvent, stats })
  }
  return {
    period,
    day: day.label,
    combined: {
      ordersPaid: businesses.reduce((sum, b) => sum + b.stats.ordersPaid, 0),
      salesCents: businesses.reduce((sum, b) => sum + b.stats.salesCents, 0),
    },
    businesses,
  }
}
