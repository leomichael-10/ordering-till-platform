import type { Prisma } from '@prisma/client'

export const staffOrderInclude = {
  lines: { select: { nameSnapshot: true, unitPriceCents: true, qty: true, isGift: true } },
  createdBy: { select: { displayName: true, role: true } },
  collectedBy: { select: { displayName: true } },
  cancelledBy: { select: { displayName: true } },
} satisfies Prisma.OrderInclude

export type StaffOrderRow = Prisma.OrderGetPayload<{ include: typeof staffOrderInclude }>

/** What the till and waiter screens see of an order. */
export function serializeStaffOrder(order: StaffOrderRow) {
  return {
    id: order.id,
    token: order.token,
    code: order.code,
    status: order.status,
    version: order.version,
    staffDiscount: order.staffDiscount,
    subtotalCents: order.subtotalCents,
    giftCents: order.giftCents,
    discountCents: order.discountCents,
    totalCents: order.totalCents,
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
