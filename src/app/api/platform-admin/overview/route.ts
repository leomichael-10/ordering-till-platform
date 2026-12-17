import { NextResponse } from 'next/server'
import { readAdminCookie, requireAdmin } from '../../../../lib/adminSession'
import { UnauthenticatedError } from '../../../../lib/auth'
import { adminOverview } from '../../../../lib/overview'

/** How each linked business is doing, per staff member. `period` is `today` (default) or `event`. */
export async function GET(request: Request) {
  let admin
  try {
    admin = await requireAdmin(readAdminCookie(request))
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    }
    throw error
  }
  const period = new URL(request.url).searchParams.get('period') === 'event' ? 'event' : 'today'
  return NextResponse.json(await adminOverview(admin, period))
}
