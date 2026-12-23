import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { requireOwner, readSessionCookie } from '../../../../lib/auth'
import { staffAuthErrorResponse as errorResponse } from '../../../../lib/apiErrors'
import { accountBusinessDay } from '../../../../lib/cairoDay'
import { businessStats } from '../../../../lib/staffStats'

/** Sales and per-staff figures for the owner: today (Cairo) or the current event. */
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
