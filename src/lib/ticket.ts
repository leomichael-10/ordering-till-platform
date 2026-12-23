/** E1: the customer's ticket keeps checking until the drinks are handed over or the order is cancelled. */
export function ticketPollingDone(order: { status: string; collectedAt?: string | null }): boolean {
  return order.status === 'CANCELLED' || Boolean(order.collectedAt)
}
