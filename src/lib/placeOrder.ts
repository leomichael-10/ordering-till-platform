import { createHash } from 'crypto'
import { Prisma, type Order } from '@prisma/client'
import { prisma } from './prisma'
import { computeTotals } from './totals'
import { generateOrderToken, generateCodeSuffix } from './orderIdentity'

export type CartLine = { menuItemId: string; qty: number; isGift?: boolean }

/** Below this, an order counts as taken live, not recovered from an offline queue; at or past
 *  it, B5's leniency applies: never refuse for availability or price drift, just flag it. */
export const LATE_ARRIVAL_THRESHOLD_MS = 2 * 60 * 1000
/** How far a device's `takenAt` may stray from the server's own clock before it is refused
 *  outright (400), rather than trusted to place the order in the right event or day. */
export const MAX_TAKEN_AT_PAST_MS = 24 * 60 * 60 * 1000
export const MAX_TAKEN_AT_FUTURE_MS = 5 * 60 * 1000

export function isValidCartLine(line: unknown): line is CartLine {
  return (
    typeof line === 'object' && line !== null &&
    typeof (line as { menuItemId?: unknown }).menuItemId === 'string' &&
    Number.isInteger((line as { qty?: unknown }).qty) &&
    (line as { qty: number }).qty >= 1 &&
    (line as { qty: number }).qty <= 99 &&
    ((line as { isGift?: unknown }).isGift === undefined || typeof (line as { isGift?: unknown }).isGift === 'boolean')
  )
}

export function isValidCart(lines: unknown): lines is CartLine[] {
  return Array.isArray(lines) && lines.length > 0 && lines.length <= 50 && lines.every(isValidCartLine)
}

export type ResolvedLine = { line: CartLine; item: { id: string; name: string; priceCents: number } }

/** Checks every line against the account's live menu. Never trusts a price from the client. */
export async function resolveCartLines(
  accountId: string,
  lines: CartLine[],
  options: {
    /** An order that sat offline for a while is saved anyway even if a line has since gone
     *  archived or unavailable, at the item's current price (B5) — but an item that does not
     *  belong to this account at all is still refused, leniency or not. */
    allowUnavailable?: boolean
  } = {}
): Promise<{ ok: true; lines: ResolvedLine[] } | { ok: false; menuItemId: string; name?: string }> {
  const resolved: ResolvedLine[] = []
  for (const line of lines) {
    const item = await prisma.menuItem.findFirst({ where: { id: line.menuItemId, accountId } })
    if (!item) {
      return { ok: false, menuItemId: line.menuItemId }
    }
    if (!options.allowUnavailable && (item.archived || !item.available)) {
      return { ok: false, menuItemId: line.menuItemId, name: item.name }
    }
    resolved.push({ line, item })
  }
  return { ok: true, lines: resolved }
}

export type PlaceOrderInput = {
  account: { id: string; codePrefix: string }
  eventId: string
  idempotencyKey: string
  lines: ResolvedLine[]
  /** The code the device showed before contacting the server (offline-first creation). */
  requestedCode?: string
  /** When the order was actually taken on the device, if it sat in an offline queue before
   *  reaching the server — used as `placedAt` instead of the moment the request is processed. */
  takenAt?: Date
  /** The subtotal the device showed before it ever reached the server (B5's drift flag). */
  offlineTotalCents?: number
  /**
   * Set for an order a waiter or cashier rings up, stamped with who created it. A counter
   * order (cashier or owner, cash already in hand) is created PAID immediately
   * (`immediatePay: true`). A waiter's table order is created PLACED, unpaid, until the
   * cashier later takes the cash (`immediatePay: false`). Left out entirely for a customer's
   * own order (PLACED, no creator).
   */
  takenBy?: { userId: string; staffDiscount: boolean; discountPct: number; immediatePay: boolean }
}

export type PlaceOrderResult =
  | { kind: 'created'; order: Order }
  | { kind: 'replayed'; order: Order }
  | { kind: 'conflict'; order: Order }
  | { kind: 'not-found' }
  | { kind: 'no-unique-code' }

/**
 * A stable fingerprint of what the client asked for, to tell a genuine retry from a reused
 * key. Built from the raw cart (not the resolved menu lookup), so a caller can check it before
 * resolving lines against the menu — a replay must succeed even if an item has since gone
 * unavailable.
 */
export function hashCartContent(lines: CartLine[], staffDiscount: boolean): string {
  const normalized = lines
    .map(({ menuItemId, qty, isGift }) => ({ menuItemId, qty, isGift: isGift === true }))
    .sort((a, b) => a.menuItemId.localeCompare(b.menuItemId) || a.qty - b.qty || Number(a.isGift) - Number(b.isGift))
  return createHash('sha256').update(JSON.stringify({ lines: normalized, staffDiscount })).digest('hex')
}

/**
 * Writes an order and its lines in one transaction, with server-computed totals, price
 * snapshots, an unguessable token and a short code unique within the event. A repeated
 * idempotency key with the same content returns the existing order instead of a second one;
 * with different content, it is a conflict (the caller decides how to report it).
 */
export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const { account, eventId, idempotencyKey, lines, requestedCode, takenAt, offlineTotalCents, takenBy } = input
  const staffDiscount = takenBy?.staffDiscount ?? false
  const contentHash = hashCartContent(
    lines.map(({ line, item }) => ({ menuItemId: item.id, qty: line.qty, isGift: line.isGift })),
    staffDiscount
  )

  const existing = await prisma.order.findUnique({ where: { idempotencyKey } })
  if (existing) {
    if (existing.accountId !== account.id) return { kind: 'not-found' }
    if (existing.contentHash !== null && existing.contentHash !== contentHash) return { kind: 'conflict', order: existing }
    return { kind: 'replayed', order: existing }
  }

  const discountPct = staffDiscount ? (takenBy?.discountPct ?? 0) : 0
  const totals = computeTotals(
    lines.map(({ line, item }) => ({ unitPriceCents: item.priceCents, qty: line.qty, isGift: line.isGift === true })),
    staffDiscount,
    discountPct
  )
  const token = generateOrderToken()
  const now = new Date()
  // Fixed once, here, at creation — never recomputed later, so an order already on screen
  // doesn't flip into "late" out from under the till (B7).
  const arrivedLate = takenAt !== undefined && now.getTime() - takenAt.getTime() > LATE_ARRIVAL_THRESHOLD_MS
  const wantsDeviceCode = typeof requestedCode === 'string' && requestedCode.startsWith(`${account.codePrefix}-`)

  for (let attempt = 0; attempt < 5; attempt++) {
    // Try the device's own code first; every later attempt (it was already taken) falls back
    // to a freshly generated one, but the device's original choice stays on the row either way.
    const code = attempt === 0 && wantsDeviceCode ? (requestedCode as string) : `${account.codePrefix}-${generateCodeSuffix()}`
    try {
      const order = await prisma.$transaction(async (tx) => {
        const created = await tx.order.create({
          data: {
            accountId: account.id,
            eventId,
            token,
            code,
            requestedCode: requestedCode ?? null,
            contentHash,
            idempotencyKey,
            staffDiscount,
            discountPct,
            subtotalCents: totals.subtotalCents,
            giftCents: totals.giftCents,
            discountCents: totals.discountCents,
            totalCents: totals.totalCents,
            offlineTotalCents: offlineTotalCents ?? null,
            arrivedLate,
            placedAt: takenAt ?? now,
            ...(takenBy
              ? takenBy.immediatePay
                ? { status: 'PAID' as const, createdById: takenBy.userId, paidById: takenBy.userId, paidAt: now }
                : { createdById: takenBy.userId }
              : {}),
          },
        })
        await tx.orderLine.createMany({
          data: lines.map(({ line, item }) => ({
            orderId: created.id,
            menuItemId: item.id,
            nameSnapshot: item.name,
            unitPriceCents: item.priceCents,
            qty: line.qty,
            isGift: line.isGift === true,
          })),
        })
        return created
      })
      return { kind: 'created', order }
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error
      }
      // Either a concurrent request won the idempotencyKey race, or this attempt's
      // (eventId, code) suffix collided — tell which by checking for the winner.
      const winner = await prisma.order.findUnique({ where: { idempotencyKey } })
      if (winner) {
        if (winner.accountId !== account.id) return { kind: 'not-found' }
        if (winner.contentHash !== null && winner.contentHash !== contentHash) return { kind: 'conflict', order: winner }
        return { kind: 'replayed', order: winner }
      }
    }
  }
  return { kind: 'no-unique-code' }
}
