import type { Prisma } from '@prisma/client'

export const staffOrderInclude = {
  lines: { select: { id: true, menuItemId: true, nameSnapshot: true, unitPriceCents: true, qty: true, isGift: true } },
  createdBy: { select: { displayName: true, role: true } },
  collectedBy: { select: { displayName: true } },
  cancelledBy: { select: { displayName: true } },
  event: { select: { name: true } },
} satisfies Prisma.OrderInclude

export type StaffOrderRow = Prisma.OrderGetPayload<{ include: typeof staffOrderInclude }>

/** What the till and waiter screens see of an order. */
export function serializeStaffOrder(order: StaffOrderRow) {
  return {
    id: order.id,
    token: order.token,
    code: order.code,
    // Open orders from every event stay on the till (an older one is marked with its name).
    eventId: order.eventId,
    eventName: order.event.name,
    status: order.status,
    version: order.version,
    staffDiscount: order.staffDiscount,
    subtotalCents: order.subtotalCents,
    giftCents: order.giftCents,
    discountCents: order.discountCents,
    totalCents: order.totalCents,
    // The subtotal shown to staff before this order ever reached the server, if it sat
    // offline for a while — null for an order that never did. Compare against totalCents to
    // flag a price or availability drift (B5); never used for money.
    offlineTotalCents: order.offlineTotalCents,
    // True when this order reached the server more than 2 minutes after it was actually
    // taken (B7) — the till shows it as "Arrived late" instead of auto-printing it.
    arrivedLate: order.arrivedLate,
    note: order.note,
    lines: order.lines,
    // null createdBy means the customer ordered on their own phone.
    takenBy: order.createdBy ? { name: order.createdBy.displayName, role: order.createdBy.role } : null,
    placedAt: order.placedAt,
    paidAt: order.paidAt,
    printedAt: order.printedAt,
    collectedAt: order.collectedAt,
    collectedBy: order.collectedBy?.displayName ?? null,
    cancelledAt: order.cancelledAt,
    cancelledBy: order.cancelledBy?.displayName ?? null,
    cancelReason: order.cancelReason,
  }
}

export type StaffOrderView = ReturnType<typeof serializeStaffOrder>
