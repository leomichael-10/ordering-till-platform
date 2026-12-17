import { NextResponse } from 'next/server'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../../lib/auth'
import { staffAuthErrorResponse } from '../../../../../lib/apiErrors'
import { cairoDayRange } from '../../../../../lib/cairoDay'
import { myDayStats } from '../../../../../lib/staffStats'

/** The signed-in staff member's own orders and sales for today (Cairo time). */
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug')
  if (!slug) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  let staff
  try {
    staff = await requireRole(readSessionCookie(request), slug, ORDER_TAKING_ROLES)
  } catch (error) {
    return staffAuthErrorResponse(error)
  }
  const range = cairoDayRange()
  return NextResponse.json({ day: range.label, ...(await myDayStats(staff.accountId, staff.userId, range)) })
}
