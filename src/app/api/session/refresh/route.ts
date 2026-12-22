import { NextResponse } from 'next/server'
import { MustChangePasswordError, readSessionCookie, requireStaff, TenantMismatchError, UnauthenticatedError } from '../../../../lib/auth'
import { homePathFor } from '../../../../lib/roles'
import { createSessionToken, SESSION_COOKIE_NAME } from '../../../../lib/session'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60

/**
 * A role change (or a forced password reset) doesn't reissue the signed-in browser's session
 * cookie, so its JWT can go stale: middleware gates /till, /admin and /waiter by that stale
 * role, while each page re-checks the role fresh from the database. A page whose fresh check
 * disagrees with middleware's stale one is redirected here instead of straight to the other
 * section, because /api/* is exempt from middleware's gate: this route re-reads the role (and
 * mustChangePassword) live, reissues a cookie that matches the database, and only then sends
 * the browser to its real home — which middleware will now also agree with.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug')
  if (!slug) {
    return NextResponse.json({ error: 'Missing slug' }, { status: 400 })
  }

  const cookieValue = readSessionCookie(request)

  let staff
  try {
    staff = await requireStaff(cookieValue, slug)
  } catch (error) {
    if (error instanceof MustChangePasswordError) {
      return NextResponse.redirect(new URL(`/${slug}/change-password`, request.url))
    }
    if (error instanceof UnauthenticatedError || error instanceof TenantMismatchError) {
      return NextResponse.redirect(new URL(`/${slug}/staff`, request.url))
    }
    throw error
  }

  const token = await createSessionToken({
    userId: staff.userId,
    accountId: staff.accountId,
    role: staff.role,
    mustChangePassword: false,
  })

  const response = NextResponse.redirect(new URL(homePathFor(slug, staff.role), request.url))
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SIXTEEN_HOURS_SECONDS,
  })
  return response
}
