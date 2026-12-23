import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { requireOwner, readSessionCookie } from '../../../../lib/auth'
import { staffAuthErrorResponse as errorResponse } from '../../../../lib/apiErrors'
import { accountBusinessDay, dayRangeForLabel } from '../../../../lib/cairoDay'
import { dayReport } from '../../../../lib/dayReport'
import { businessStats } from '../../../../lib/staffStats'

/** Sales and per-staff figures for the owner: today (Cairo), the current event, or any day's full report (D3). */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug')
  if (typeof slug !== 'string') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  let owner
  try {
    owner = await requireOwner(readSessionCookie(request), slug)
  } catch (error) {
    return errorResponse(error)
  }

  if (url.searchParams.get('period') === 'day') {
    const account = await prisma.account.findUniqueOrThrow({ where: { id: owner.accountId }, select: { dayStartHour: true } })
    const range = dayRangeForLabel(url.searchParams.get('day') ?? '', account.dayStartHour)
    if (!range) return NextResponse.json({ error: 'day must be a date like 2026-12-22' }, { status: 400 })
    return NextResponse.json({ period: 'day', day: range.label, report: await dayReport(owner.accountId, range) })
  }

  const period = url.searchParams.get('period') === 'event' ? 'event' : 'today'
  const day = await accountBusinessDay(owner.accountId)
  const currentEvent = await prisma.event.findFirst({
    where: { accountId: owner.accountId, isCurrent: true },
    select: { id: true, name: true, orderingOpen: true },
  })

  const stats =
    period === 'event'
      ? await businessStats(owner.accountId, { kind: 'event', eventId: currentEvent?.id ?? '__none__' })
      : await businessStats(owner.accountId, { kind: 'day', start: day.start, end: day.end })

  return NextResponse.json({ period, day: day.label, currentEvent, stats })
}
