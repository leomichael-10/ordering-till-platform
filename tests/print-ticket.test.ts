import { describe, it, expect } from 'vitest'
import { ticketModel } from '../src/components/staff/printTicketModel'
import type { StaffOrder } from '../src/components/staff/format'

function order(overrides: Partial<StaffOrder> = {}): StaffOrder {
  return {
    id: 'o1', token: 't', code: 'CH-4K7P', eventId: 'e', eventName: 'Night', status: 'PLACED', version: 0, staffDiscount: false,
    subtotalCents: 13500, giftCents: 4500, discountCents: 0, totalCents: 9000, offlineTotalCents: null, arrivedLate: false, note: 'No sugar',
    lines: [
      { id: 'l1', menuItemId: 'm1', nameSnapshot: 'لاتيه', unitPriceCents: 4500, qty: 2, isGift: false },
      { id: 'l2', menuItemId: 'm1', nameSnapshot: 'لاتيه', unitPriceCents: 4500, qty: 1, isGift: true },
    ],
    takenBy: { name: 'Sara', role: 'WAITER' }, placedAt: '2026-12-23T10:00:00Z', paidAt: null, printedAt: null, collectedAt: null,
    collectedBy: null, cancelledAt: null, cancelledBy: null, cancelReason: null,
    ...overrides,
  } as StaffOrder
}

describe('ticketModel (C9)', () => {
  it('has the code, who took it, every line with its price, gifts, note and total', () => {
    const t = ticketModel(order(), 'EGP')
    expect(t.code).toBe('CH-4K7P')
    expect(t.takenBy).toBe('Waiter: Sara')
    expect(t.lines).toEqual([
      { qty: 2, name: 'لاتيه', gift: false, price: '90.00 EGP' },
      { qty: 1, name: 'لاتيه', gift: true, price: 'GIFT' },
    ])
    expect(t.giftLine).toBe('Gifts −45.00 EGP')
    expect(t.note).toBe('No sugar')
    expect(t.total).toBe('90.00 EGP')
  })

  it('says NOT PAID for an unpaid order and PAID for a paid one', () => {
    expect(ticketModel(order(), 'EGP').payment).toBe('NOT PAID')
    expect(ticketModel(order({ status: 'PAID', paidAt: '2026-12-23T10:05:00Z' }), 'EGP').payment).toBe('PAID')
    expect(ticketModel(order({ status: 'CANCELLED', cancelledAt: '2026-12-23T10:05:00Z' }), 'EGP').payment).toBe('CANCELLED')
  })

  it('says Customer for a self-order', () => {
    expect(ticketModel(order({ takenBy: null }), 'EGP').takenBy).toBe('Customer')
  })

  it('keeps all 15 lines of a long order', () => {
    const lines = Array.from({ length: 15 }, (_, i) => ({ id: `l${i}`, menuItemId: `m${i}`, nameSnapshot: `مشروب طويل الاسم رقم ${i + 1}`, unitPriceCents: 1000, qty: 1, isGift: false }))
    expect(ticketModel(order({ lines }), 'EGP').lines).toHaveLength(15)
  })
})
