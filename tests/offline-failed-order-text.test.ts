import { describe, expect, it } from 'vitest'
import { formatFailedActionDetails, formatFailedOrderDetails } from '../src/lib/offline/failedOrderText'
import type { QueuedStaffOrder } from '../src/lib/offline/queue'

function order(overrides: Partial<QueuedStaffOrder> = {}): QueuedStaffOrder {
  return {
    idempotencyKey: 'key-1',
    slug: 'choco',
    lines: [
      { menuItemId: 'item-1', qty: 2, isGift: false, nameSnapshot: 'Americano', unitPriceCents: 4500 },
      { menuItemId: 'item-2', qty: 1, isGift: false, nameSnapshot: 'Croissant', unitPriceCents: 2000 },
    ],
    staffDiscount: false,
    queuedAt: '2026-12-23T10:00:00.000Z',
    lastError: 'There is no current event.',
    ...overrides,
  }
}

describe('formatFailedOrderDetails', () => {
  it('lists each line by name and quantity, the total, and the server\'s own rejection reason', () => {
    const text = formatFailedOrderDetails(order(), 'EGP')
    expect(text).toContain('2x Americano')
    expect(text).toContain('1x Croissant')
    expect(text).toContain('110.00 EGP')
    expect(text).toContain('There is no current event.')
  })

  it('uses the total shown to staff while offline (B5) when the order has one, not the lines total', () => {
    const text = formatFailedOrderDetails(order({ offlineTotalCents: 9999 }), 'EGP')
    expect(text).toContain('99.99 EGP')
  })

  it('falls back to "Unknown" when the order somehow has no recorded error', () => {
    const text = formatFailedOrderDetails(order({ lastError: undefined }), 'EGP')
    expect(text).toContain('Unknown')
  })
})

describe('formatFailedActionDetails (B8 review point 2: pickups and payments, not only new orders)', () => {
  it('names the action, the order and the server\'s own rejection reason', () => {
    const text = formatFailedActionDetails('Payment', 'order-123', '2026-12-23T10:00:00.000Z', 'This order changed')
    expect(text).toContain('Payment')
    expect(text).toContain('order-123')
    expect(text).toContain('This order changed')
  })

  it('falls back to "Unknown" when there is no recorded error', () => {
    const text = formatFailedActionDetails('Pickup', 'order-123', '2026-12-23T10:00:00.000Z', undefined)
    expect(text).toContain('Unknown')
  })
})
