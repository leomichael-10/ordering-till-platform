import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../lib/auth'
import { readJson, staffAuthErrorResponse } from '../../../../lib/apiErrors'
import { isValidCart, placeOrder, resolveCartLines } from '../../../../lib/placeOrder'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'

/**
 * A waiter (at a table) or a cashier/owner (at the counter) takes an order. A counter order is
 * already paid in cash, so it is created PAID at once and the laptop prints it straight away.
 * A waiter's table order is created PLACED (unpaid): the laptop prints it on arrival, and the
 * waiter collects the cash from the cashier later, alone or with their other unpaid orders.
 * Works even when customer self-ordering is closed.
 */
export async function POST(request: Request) {
  const body = await readJson<{ slug?: unknown; idempotencyKey?: unknown; lines?: unknown; staffDiscount?: unknown }>(request)
  if (!body) {
    return NextResponse.json({ error: 'Malformed request body' }, { status: 400 })
  }
  if (typeof body.slug !== 'string') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  let staff
  try {
    staff = await requireRole(readSessionCookie(request), body.slug, ORDER_TAKING_ROLES)
  } catch (error) {
    return staffAuthErrorResponse(error)
  }

  const { idempotencyKey, lines } = body
  if (
    typeof idempotencyKey !== 'string' || idempotencyKey.length === 0 || idempotencyKey.length > 100 ||
    !isValidCart(lines) ||
    (body.staffDiscount !== undefined && typeof body.staffDiscount !== 'boolean')
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const account = await prisma.account.findUniqueOrThrow({ where: { id: staff.accountId } })
  const currentEvent = await prisma.event.findFirst({ where: { accountId: account.id, isCurrent: true } })
  if (!currentEvent) {
    return NextResponse.json({ error: 'There is no current event. Ask the owner to start one.' }, { status: 409 })
  }

  const resolved = await resolveCartLines(account.id, lines)
  if (!resolved.ok) {
    return NextResponse.json(
      { error: 'Item no longer available', menuItemId: resolved.menuItemId, ...(resolved.name ? { name: resolved.name } : {}) },
      { status: 409 }
    )
  }

  // A waiter can never gift a line, no matter what the request body claims; only a cashier or owner can.
  const canGift = staff.role === 'OWNER' || staff.role === 'CASHIER'
  const staffLines = canGift ? resolved.lines : resolved.lines.map(({ line, item }) => ({ line: { ...line, isGift: false }, item }))

  const result = await placeOrder({
    account,
    eventId: currentEvent.id,
    idempotencyKey,
    lines: staffLines,
    takenBy: {
      userId: staff.userId,
      staffDiscount: body.staffDiscount === true,
      discountPct: currentEvent.staffDiscountPct,
      immediatePay: staff.role !== 'WAITER',
    },
  })
  if (result.kind === 'not-found') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (result.kind === 'no-unique-code') {
    return NextResponse.json({ error: 'Could not generate a unique order code' }, { status: 500 })
  }

  const order = await prisma.order.findUniqueOrThrow({ where: { id: result.order.id }, include: staffOrderInclude })
  return NextResponse.json(serializeStaffOrder(order), { status: 201 })
}
