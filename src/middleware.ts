import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE_NAME, verifySessionToken } from './lib/session'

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

  if (section === 'admin' && payload.role !== 'OWNER') {
    return NextResponse.redirect(new URL(`/${slug}/till`, request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ['/:slug/till/:path*', '/:slug/admin/:path*'],
}
