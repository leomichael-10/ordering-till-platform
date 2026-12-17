import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import { checkRateLimit, getClientIp } from '../../../../../lib/rateLimit'
import { isValidCart, placeOrder, resolveCartLines } from '../../../../../lib/placeOrder'

type OrderRequestBody = {
  idempotencyKey?: unknown
  lines?: unknown
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const rateLimit = await checkRateLimit(`orders:${getClientIp(request)}`, 10, 60_000)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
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
    !isValidCart(lines)
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const existing = await prisma.order.findUnique({ where: { idempotencyKey } })
  if (existing) {
    if (existing.accountId !== account.id) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    return NextResponse.json(
      { token: existing.token, code: existing.code, totalCents: existing.totalCents },
      { status: 201 }
    )
  }

  const currentEvent = await prisma.event.findFirst({ where: { accountId: account.id, isCurrent: true } })
  if (!currentEvent || !currentEvent.orderingOpen) {
    return NextResponse.json({ error: 'Ordering is closed for this business right now' }, { status: 409 })
  }

  const resolved = await resolveCartLines(account.id, lines)
  if (!resolved.ok) {
    return NextResponse.json(
      { error: 'Item no longer available', menuItemId: resolved.menuItemId, ...(resolved.name ? { name: resolved.name } : {}) },
      { status: 409 }
    )
  }

  const result = await placeOrder({ account, eventId: currentEvent.id, idempotencyKey, lines: resolved.lines })
  if (result.kind === 'not-found') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (result.kind === 'no-unique-code') {
    return NextResponse.json({ error: 'Could not generate a unique order code' }, { status: 500 })
  }
  const { order } = result
  return NextResponse.json({ token: order.token, code: order.code, totalCents: order.totalCents }, { status: 201 })
}
