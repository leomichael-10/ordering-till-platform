/** E1: the customer's ticket keeps checking until the drinks are handed over or the order is cancelled. */
export function ticketPollingDone(order: { status: string; collectedAt?: string | null }): boolean {
  return order.status === 'CANCELLED' || Boolean(order.collectedAt)
}

/**
 * E2: the one place a ticket link is built. In the browser the current site's address comes
 * first (a preview or a new domain then always points to itself), then NEXT_PUBLIC_BASE_URL.
 */
export function ticketUrl(
  token: string,
  { origin, baseUrl }: { origin?: string; baseUrl?: string } = {
    origin: typeof window !== 'undefined' ? window.location.origin : undefined,
    baseUrl: process.env.NEXT_PUBLIC_BASE_URL,
  }
): string {
  const base = (origin || baseUrl || '').replace(/\/+$/, '')
  return `${base}/o/${token}`
}

export type TicketStep = { label: 'Ordered' | 'Paid' | 'Collected'; state: 'done' | 'current' | 'todo' }

/** F3: the three steps on the customer's ticket. A cancelled order shows none. */
export function ticketSteps(order: { status: string; collectedAt?: string | null }): TicketStep[] {
  if (order.status === 'CANCELLED') return []
  const paid = order.status === 'PAID'
  const collected = paid && Boolean(order.collectedAt)
  return [
    { label: 'Ordered', state: 'done' },
    { label: 'Paid', state: paid ? 'done' : 'current' },
    { label: 'Collected', state: collected ? 'done' : paid ? 'current' : 'todo' },
  ]
}
