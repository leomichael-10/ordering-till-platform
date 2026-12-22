export function formatPrice(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`
}

export function formatCairoTime(value: string | Date | null): string {
  if (!value) return ''
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}

export function ticketUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_URL || (typeof window !== 'undefined' ? window.location.origin : '')
  return `${base}/o/${token}`
}

export type StaffOrder = {
  id: string
  token: string
  code: string
  status: 'PLACED' | 'CLAIMED' | 'PAID' | 'CANCELLED'
  version: number
  staffDiscount: boolean
  subtotalCents: number
  giftCents: number
  discountCents: number
  totalCents: number
  note: string | null
  lines: { nameSnapshot: string; unitPriceCents: number; qty: number; isGift: boolean }[]
  takenBy: { name: string; role: 'OWNER' | 'CASHIER' | 'WAITER' } | null
  placedAt: string
  paidAt: string | null
  printedAt: string | null
  collectedAt: string | null
  collectedBy: string | null
  cancelledAt: string | null
  cancelledBy: string | null
  cancelReason: string | null
}

export function takenByLabel(order: StaffOrder): string {
  if (!order.takenBy) return 'Customer self-order'
  return order.takenBy.role === 'WAITER' ? `Waiter: ${order.takenBy.name}` : `Counter: ${order.takenBy.name}`
}
