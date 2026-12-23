import { NextResponse } from 'next/server'
import { Prisma, type DayClose } from '@prisma/client'
import { prisma } from '../../../../lib/prisma'
import { tillStaff } from '../../../../lib/tillRoute'
import { readJson } from '../../../../lib/apiErrors'
import { businessDayRange, dayRangeForLabel } from '../../../../lib/cairoDay'
import { arrivedAfterClosing, daySummary } from '../../../../lib/dayClose'

/** D2: close a business day. GET shows the figures (and the saved record once closed); POST closes it. */

async function resolveDay(accountId: string, label: string | null | undefined) {
  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId }, select: { dayStartHour: true } })
  if (label === null || label === undefined || label === '') return businessDayRange(new Date(), account.dayStartHour)
  return dayRangeForLabel(label, account.dayStartHour)
}

function serializeClose(close: DayClose) {
  return { ...close, dayStart: close.dayStart.toISOString(), dayEnd: close.dayEnd.toISOString(), closedAt: close.closedAt.toISOString() }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const auth = await tillStaff(request, url.searchParams.get('slug') ?? undefined)
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const day = await resolveDay(accountId, url.searchParams.get('day'))
  if (!day) return NextResponse.json({ error: 'day must be a date like 2026-12-22' }, { status: 400 })

  const [summary, close] = await Promise.all([
    daySummary(accountId, day),
    prisma.dayClose.findUnique({ where: { accountId_dayLabel: { accountId, dayLabel: day.label } } }),
  ])
  return NextResponse.json({
    day: { label: day.label, start: day.start.toISOString(), end: day.end.toISOString() },
    summary,
    close: close ? serializeClose(close) : null,
    arrivedAfterClosing: close ? await arrivedAfterClosing(accountId, day, close.closedAt) : [],
  })
}

export async function POST(request: Request) {
  const body = await readJson<{ slug?: unknown; day?: unknown; countedCents?: unknown; acknowledgeUnpaid?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId, userId } = auth.staff

  if (!Number.isInteger(body?.countedCents) || (body!.countedCents as number) < 0) {
    return NextResponse.json({ error: 'countedCents must be a whole number of piastres, 0 or more' }, { status: 400 })
  }
  if (body?.day !== undefined && typeof body.day !== 'string') {
    return NextResponse.json({ error: 'day must be a date like 2026-12-22' }, { status: 400 })
  }
  const day = await resolveDay(accountId, body?.day as string | undefined)
  if (!day) return NextResponse.json({ error: 'day must be a date like 2026-12-22' }, { status: 400 })

  const existing = await prisma.dayClose.findUnique({ where: { accountId_dayLabel: { accountId, dayLabel: day.label } } })
  if (existing) return NextResponse.json({ error: 'This day is already closed.', close: serializeClose(existing) }, { status: 409 })

  const summary = await daySummary(accountId, day)
  if (summary.waitersOwe.length > 0 && body?.acknowledgeUnpaid !== true) {
    const owed = summary.waitersOwe.reduce((sum, w) => sum + w.totalCents, 0)
    return NextResponse.json(
      { warning: `Waiters still owe for ${summary.waitersOwe.reduce((n, w) => n + w.orders, 0)} order(s) of this day. Close anyway?`, owedCents: owed, summary },
      { status: 409 }
    )
  }

  const closer = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } })
  const countedCents = body!.countedCents as number
  try {
    const close = await prisma.dayClose.create({
      data: {
        accountId, dayLabel: day.label, dayStart: day.start, dayEnd: day.end,
        closedById: userId, closedByName: closer.displayName,
        countedCents, expectedCents: summary.expectedCents, differenceCents: countedCents - summary.expectedCents,
        summary: summary as unknown as Prisma.InputJsonValue,
      },
    })
    return NextResponse.json({ close: serializeClose(close) }, { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await prisma.dayClose.findUniqueOrThrow({ where: { accountId_dayLabel: { accountId, dayLabel: day.label } } })
      return NextResponse.json({ error: 'This day is already closed.', close: serializeClose(winner) }, { status: 409 })
    }
    throw error
  }
}
