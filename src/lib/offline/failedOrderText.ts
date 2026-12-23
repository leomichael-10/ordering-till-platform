import type { QueuedStaffOrder } from './queue'
import { formatPrice } from '../price'

/**
 * Plain-text summary of a queued order the server has definitely rejected, for a staff member
 * to copy and hand to someone else (spec B10: "let staff retry or copy the details").
 */
export function formatFailedOrderDetails(order: QueuedStaffOrder, currency: string): string {
  const lineText = order.lines.map((line) => `${line.qty}x ${line.nameSnapshot ?? line.menuItemId}`).join(', ')
  const totalCents = order.offlineTotalCents ?? order.lines.reduce((sum, line) => sum + (line.unitPriceCents ?? 0) * line.qty, 0)
  return [
    `Order not sent (queued ${order.queuedAt})`,
    lineText,
    `Total: ${formatPrice(totalCents, currency)}`,
    `Reason: ${order.lastError ?? 'Unknown'}`,
  ].join('\n')
}

/**
 * Plain-text summary of a rejected queued pickup or payment (B8 review point 2: real
 * conflicts must stay visible, not only for new orders). Neither queue carries item lines —
 * only the order id it refers to.
 */
export function formatFailedActionDetails(label: string, orderId: string, queuedAt: string, error: string | undefined): string {
  return [`${label} not sent (queued ${queuedAt})`, `Order: ${orderId}`, `Reason: ${error ?? 'Unknown'}`].join('\n')
}
