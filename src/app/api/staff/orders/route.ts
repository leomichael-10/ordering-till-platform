import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { readSessionCookie, requireRole, ORDER_TAKING_ROLES } from '../../../../lib/auth'
import { readJson, staffAuthErrorResponse } from '../../../../lib/apiErrors'
import {
  hashCartContent,
  isValidCart,
  placeOrder,
  resolveCartLines,
  LATE_ARRIVAL_THRESHOLD_MS,
  MAX_TAKEN_AT_FUTURE_MS,
  MAX_TAKEN_AT_PAST_MS,
} from '../../../../lib/placeOrder'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'
import { computeTotals } from '../../../../lib/totals'

/**
 * A waiter (at a table) or a cashier/owner (at the counter) takes an order. A counter order is
 * already paid in cash, so it is created PAID at once and the laptop prints it straight away.
 * A waiter's table order is created PLACED (unpaid): the laptop prints it on arrival, and the
 * waiter collects the cash from the cashier later, alone or with their other unpaid orders.
 * Works even when customer self-ordering is closed.
 */
export async function POST(request: Request) {
  const body = await readJson<{
    slug?: unknown
    idempotencyKey?: unknown
    lines?: unknown
    staffDiscount?: unknown
    requestedCode?: unknown
    /** The event the device had loaded when it took this order (B5): honoured over whatever
     *  event is current now, so an order taken offline stays on the day it was actually taken. */
    eventId?: unknown
    /** When the device actually took the order, if it sat in an offline queue before this
     *  request was made (B5). */
    takenAt?: unknown
    /** The subtotal shown to staff on the device, before it ever reached the server (B5). */
    offlineTotalCents?: unknown
    /** Who was actually signed in on the device when this order was taken, if it sat in an
     *  offline queue before this request was made (B9). Checked against whoever is signed in
     *  NOW: if a different person has since signed in on the same device, the order is held
     *  rather than silently sent under their name — it is sent once the original person signs
     *  back in. Omitted by any caller that isn't the staff order pad (nothing to check then). */
    takenByUserId?: unknown
    /** The final total shown to staff when they tapped, sent only by a live (not queued)
     *  request. If the server's total differs, nothing is saved (C6). */
    expectedTotalCents?: unknown
  }>(request)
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
    (body.staffDiscount !== undefined && typeof body.staffDiscount !== 'boolean') ||
    (body.requestedCode !== undefined && typeof body.requestedCode !== 'string') ||
    (body.eventId !== undefined && typeof body.eventId !== 'string') ||
    (body.takenAt !== undefined && typeof body.takenAt !== 'string') ||
    (body.offlineTotalCents !== undefined && (!Number.isInteger(body.offlineTotalCents) || (body.offlineTotalCents as number) < 0)) ||
    (body.takenByUserId !== undefined && typeof body.takenByUserId !== 'string') ||
    (body.expectedTotalCents !== undefined && !Number.isInteger(body.expectedTotalCents))
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  if (body.takenByUserId !== undefined && body.takenByUserId !== staff.userId) {
    return NextResponse.json(
      { error: 'Someone else is signed in now. This order will send once the person who took it signs back in.' },
      { status: 403 }
    )
  }
  const staffDiscount = body.staffDiscount === true
  const requestedCode = body.requestedCode as string | undefined
  const offlineTotalCents = body.offlineTotalCents as number | undefined

  const now = Date.now()
  let takenAt: Date | undefined
  if (body.takenAt !== undefined) {
    const parsed = new Date(body.takenAt as string)
    if (Number.isNaN(parsed.getTime()) || now - parsed.getTime() > MAX_TAKEN_AT_PAST_MS || parsed.getTime() - now > MAX_TAKEN_AT_FUTURE_MS) {
      return NextResponse.json({ error: 'Device time is out of range' }, { status: 400 })
    }
    takenAt = parsed
  }
  const isLate = takenAt !== undefined && now - takenAt.getTime() > LATE_ARRIVAL_THRESHOLD_MS

  const account = await prisma.account.findUniqueOrThrow({ where: { id: staff.accountId } })

  // A replay must succeed even if a line has since gone unavailable, so this is checked
  // before resolving the cart against the live menu.
  const existing = await prisma.order.findUnique({ where: { idempotencyKey } })
  if (existing) {
    if (existing.accountId !== account.id) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const contentHash = hashCartContent(lines, staffDiscount)
    const order = await prisma.order.findUniqueOrThrow({ where: { id: existing.id }, include: staffOrderInclude })
    if (existing.contentHash !== null && existing.contentHash !== contentHash) {
      return NextResponse.json(
        { error: 'This idempotency key was already used for a different order', order: serializeStaffOrder(order) },
        { status: 409 }
      )
    }
    return NextResponse.json(serializeStaffOrder(order), { status: 201 })
  }

  // An order that sat offline keeps the event it was actually taken under, even if a
  // different one is current now; otherwise this falls back to today's live behaviour.
  const requestedEventId = typeof body.eventId === 'string' ? body.eventId : undefined
  const currentEvent = requestedEventId
    ? await prisma.event.findFirst({ where: { id: requestedEventId, accountId: account.id } })
    : await prisma.event.findFirst({ where: { accountId: account.id, isCurrent: true } })
  if (!currentEvent) {
    return NextResponse.json(
      { error: requestedEventId ? 'Not found' : 'There is no current event. Ask the owner to start one.' },
      { status: requestedEventId ? 404 : 409 }
    )
  }

  const resolved = await resolveCartLines(account.id, lines, { allowUnavailable: isLate })
  if (!resolved.ok) {
    return NextResponse.json(
      { error: 'Item no longer available', menuItemId: resolved.menuItemId, ...(resolved.name ? { name: resolved.name } : {}) },
      { status: 409 }
    )
  }

  // A waiter can never gift a line, no matter what the request body claims; only a cashier or owner can.
  const canGift = staff.role === 'OWNER' || staff.role === 'CASHIER'
  const staffLines = canGift ? resolved.lines : resolved.lines.map(({ line, item }) => ({ line: { ...line, isGift: false }, item }))

  if (body.expectedTotalCents !== undefined) {
    const { totalCents } = computeTotals(
      staffLines.map(({ line, item }) => ({ unitPriceCents: item.priceCents, qty: line.qty, isGift: line.isGift === true })),
      staffDiscount,
      staffDiscount ? currentEvent.staffDiscountPct : 0
    )
    if (totalCents !== body.expectedTotalCents) {
      return NextResponse.json({ error: 'The total changed. Nothing was saved.', totalCents }, { status: 409 })
    }
  }

  const result = await placeOrder({
    account,
    eventId: currentEvent.id,
    idempotencyKey,
    lines: staffLines,
    requestedCode,
    takenAt,
    offlineTotalCents,
    takenBy: {
      userId: staff.userId,
      staffDiscount,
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
  if (result.kind === 'conflict') {
    const order = await prisma.order.findUniqueOrThrow({ where: { id: result.order.id }, include: staffOrderInclude })
    return NextResponse.json(
      { error: 'This idempotency key was already used for a different order', order: serializeStaffOrder(order) },
      { status: 409 }
    )
  }

  const order = await prisma.order.findUniqueOrThrow({ where: { id: result.order.id }, include: staffOrderInclude })
  return NextResponse.json(serializeStaffOrder(order), { status: 201 })
}
