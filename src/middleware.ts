import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE_NAME, verifySessionToken } from './lib/session'
import { homePathFor } from './lib/roles'

export default async function middleware(request: NextRequest) {
  const segments = request.nextUrl.pathname.split('/').filter(Boolean)
  const slug = segments[0]
  const section = segments[1]

  if (slug === 'api') {
    return NextResponse.next()
  }

  const cookieValue = request.cookies.get(SESSION_COOKIE_NAME)?.value
  if (!cookieValue) {
    return NextResponse.redirect(new URL(`/${slug}/staff`, request.url))
  }

  const payload = await verifySessionToken(cookieValue)
  if (!payload) {
    return NextResponse.redirect(new URL(`/${slug}/staff`, request.url))
  }

  if (payload.mustChangePassword) {
    return NextResponse.redirect(new URL(`/${slug}/change-password`, request.url))
  }

  // Each section is for its own roles; owners may open all of them. Anyone else is sent to
  // their own home screen. The pages and API routes re-check the role against the database.
  const allowed =
    (section === 'admin' && payload.role === 'OWNER') ||
    (section === 'till' && (payload.role === 'OWNER' || payload.role === 'CASHIER')) ||
    (section === 'waiter' && (payload.role === 'OWNER' || payload.role === 'WAITER'))
  if (!allowed) {
    return NextResponse.redirect(new URL(homePathFor(slug, payload.role), request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/:slug/till/:path*', '/:slug/admin/:path*', '/:slug/waiter/:path*'],
}
