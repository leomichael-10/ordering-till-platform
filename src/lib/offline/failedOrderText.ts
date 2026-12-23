import type { QueuedStaffOrder } from './queue'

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
    `Total: ${(totalCents / 100).toFixed(2)} ${currency}`,
    `Reason: ${order.lastError ?? 'Unknown'}`,
  ].join('\n')
}
