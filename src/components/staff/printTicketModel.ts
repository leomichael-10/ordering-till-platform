import { formatPrice, type StaffOrder } from './format'

/** C9: everything the bar ticket shows, worked out once so it can be tested without a printer. */
export type TicketModel = {
  code: string
  takenBy: string
  payment: 'PAID' | 'NOT PAID' | 'CANCELLED'
  lines: { qty: number; name: string; gift: boolean; price: string }[]
  giftLine: string | null
  discountLine: string | null
  total: string
  note: string | null
}

export function ticketModel(order: StaffOrder, currency: string): TicketModel {
  return {
    code: order.code,
    takenBy: !order.takenBy ? 'Customer' : order.takenBy.role === 'WAITER' ? `Waiter: ${order.takenBy.name}` : `Counter: ${order.takenBy.name}`,
    payment: order.status === 'CANCELLED' ? 'CANCELLED' : order.status === 'PAID' ? 'PAID' : 'NOT PAID',
    lines: order.lines.map((line) => ({
      qty: line.qty,
      name: line.nameSnapshot,
      gift: line.isGift,
      price: line.isGift ? 'GIFT' : formatPrice(line.unitPriceCents * line.qty, currency),
    })),
    giftLine: order.giftCents > 0 ? `Gifts −${formatPrice(order.giftCents, currency)}` : null,
    discountLine: order.discountCents > 0 ? `Staff discount −${formatPrice(order.discountCents, currency)}` : null,
    total: formatPrice(order.totalCents, currency),
    note: order.note,
  }
}
