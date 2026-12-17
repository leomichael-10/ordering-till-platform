import { NextResponse } from 'next/server'
import { readSessionCookie, requireRole, TILL_ROLES } from './auth'
import { staffAuthErrorResponse } from './apiErrors'

type TillStaff = Awaited<ReturnType<typeof requireRole<'OWNER' | 'CASHIER'>>>

/** Signs in a cashier (or owner) for a till route, or returns the error response. */
export async function tillStaff(request: Request, slug: unknown): Promise<{ staff: TillStaff } | { response: NextResponse }> {
  if (typeof slug !== 'string') {
    return { response: NextResponse.json({ error: 'Not found' }, { status: 404 }) }
  }
  try {
    return { staff: await requireRole(readSessionCookie(request), slug, TILL_ROLES) }
  } catch (error) {
    return { response: staffAuthErrorResponse(error) }
  }
}
