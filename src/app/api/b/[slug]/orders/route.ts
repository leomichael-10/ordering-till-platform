import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import { checkRateLimit, getClientIp, readCookie, RATE_LIMIT_BROWSER_COOKIE_NAME } from '../../../../../lib/rateLimit'
import { hashCartContent, isValidCart, placeOrder, resolveCartLines } from '../../../../../lib/placeOrder'

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60

type OrderRequestBody = {
  idempotencyKey?: unknown
  lines?: unknown
  requestedCode?: unknown
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  // A per-browser limit catches one phone placing many orders; the broader per-IP ceiling
  // still applies when there is no browser cookie yet (a brand new visitor is still allowed).
  const ipRateLimit = await checkRateLimit(`orders-ip:${getClientIp(request)}`, 200, 60_000)
  if (!ipRateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const browserId = readCookie(request, RATE_LIMIT_BROWSER_COOKIE_NAME)
  if (browserId) {
    const browserRateLimit = await checkRateLimit(`orders:${browserId}`, 10, 60_000)
    if (!browserRateLimit.allowed) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    }
  }

  const { slug } = await params

  let body: OrderRequestBody
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request body' }, { status: 400 })
  }

  const { idempotencyKey, lines } = body
  if (
    typeof idempotencyKey !== 'string' || idempotencyKey.length === 0 || idempotencyKey.length > 100 ||
    !isValidCart(lines) ||
    (body.requestedCode !== undefined && typeof body.requestedCode !== 'string')
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  const requestedCode = body.requestedCode as string | undefined

  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // A replay must succeed even if a line has since gone unavailable, so this is checked
  // before resolving the cart against the live menu.
  const existing = await prisma.order.findUnique({ where: { idempotencyKey } })
  if (existing) {
    if (existing.accountId !== account.id) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const contentHash = hashCartContent(lines, false)
    if (existing.contentHash !== null && existing.contentHash !== contentHash) {
      return NextResponse.json(
        {
          error: 'This idempotency key was already used for a different order',
          token: existing.token,
          code: existing.code,
          totalCents: existing.totalCents,
        },
        { status: 409 }
      )
    }
    return NextResponse.json(
      { token: existing.token, code: existing.code, totalCents: existing.totalCents },
      { status: 201 }
    )
  }

  const currentEvent = await prisma.event.findFirst({ where: { accountId: account.id, isCurrent: true } })
  if (!currentEvent || !currentEvent.orderingOpen) {
    return NextResponse.json({ error: 'Ordering is closed for this business right now', closed: true }, { status: 409 })
  }

  const resolved = await resolveCartLines(account.id, lines)
  if (!resolved.ok) {
    return NextResponse.json(
      { error: 'Item no longer available', menuItemId: resolved.menuItemId, ...(resolved.name ? { name: resolved.name } : {}) },
      { status: 409 }
    )
  }

  // A customer can never gift a line, no matter what the request body claims; only staff can.
  const customerLines = resolved.lines.map(({ line, item }) => ({ line: { ...line, isGift: false }, item }))
  const result = await placeOrder({ account, eventId: currentEvent.id, idempotencyKey, lines: customerLines, requestedCode })
  if (result.kind === 'not-found') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (result.kind === 'no-unique-code') {
    return NextResponse.json({ error: 'Could not generate a unique order code' }, { status: 500 })
  }
  if (result.kind === 'conflict') {
    return NextResponse.json(
      {
        error: 'This idempotency key was already used for a different order',
        token: result.order.token,
        code: result.order.code,
        totalCents: result.order.totalCents,
      },
      { status: 409 }
    )
  }
  const { order } = result
  const response = NextResponse.json({ token: order.token, code: order.code, totalCents: order.totalCents }, { status: 201 })
  if (!browserId) {
    response.cookies.set(RATE_LIMIT_BROWSER_COOKIE_NAME, crypto.randomUUID(), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: THIRTY_DAYS_SECONDS,
    })
  }
  return response
}
