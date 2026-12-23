import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import { requireOwner, readSessionCookie } from '../../../../../lib/auth'
import { staffAuthErrorResponse as errorResponse } from '../../../../../lib/apiErrors'
import { dayRangeForLabel } from '../../../../../lib/cairoDay'
import { dayReport, dayReportCsv } from '../../../../../lib/dayReport'

/** D3: one day's report as a CSV file that opens in Excel. */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug')
  if (typeof slug !== 'string') return NextResponse.json({ error: 'Not found' }, { status: 404 })

  let owner
  try {
    owner = await requireOwner(readSessionCookie(request), slug)
  } catch (error) {
    return errorResponse(error)
  }

  const account = await prisma.account.findUniqueOrThrow({ where: { id: owner.accountId } })
  const range = dayRangeForLabel(url.searchParams.get('day') ?? '', account.dayStartHour)
  if (!range) return NextResponse.json({ error: 'day must be a date like 2026-12-22' }, { status: 400 })

  const csv = dayReportCsv(account.name, range.label, await dayReport(owner.accountId, range), account.currency)
  return new Response(new TextEncoder().encode(csv), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="report-${account.slug}-${range.label}.csv"`,
      'cache-control': 'no-store',
    },
  })
}
