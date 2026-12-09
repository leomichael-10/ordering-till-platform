import { describe, it, expect } from 'vitest'
import { computeTotals } from '../src/lib/totals'

describe('computeTotals', () => {
  it('returns all zeros for an empty order', () => {
    expect(computeTotals([], false, 30)).toEqual({ subtotalCents: 0, giftCents: 0, discountCents: 0, totalCents: 0 })
  })

  it('counts a gift line toward subtotal and giftCents but excludes it from the total', () => {
    const result = computeTotals([{ unitPriceCents: 500, qty: 1, isGift: true }], false, 0)
    expect(result).toEqual({ subtotalCents: 500, giftCents: 500, discountCents: 0, totalCents: 0 })
  })

  it('applies the staff discount only to non-gift lines', () => {
    const lines = [
      { unitPriceCents: 500, qty: 1, isGift: true },
      { unitPriceCents: 1000, qty: 1, isGift: false },
    ]
    const result = computeTotals(lines, true, 30)
    // non-gift subtotal is 1000; discount is 30% of 1000 = 300, not 30% of 1500
    expect(result).toEqual({ subtotalCents: 1500, giftCents: 500, discountCents: 300, totalCents: 700 })
  })

  it('rounds the order-level discount with Math.round, not by summing per-line roundings', () => {
    // Two lines of 125 at 50%: order-level rounds once on the 250 subtotal -> 125.
    // Summing per-line roundings would give round(62.5)+round(62.5) = 63+63 = 126 instead.
    const lines = [
      { unitPriceCents: 125, qty: 1, isGift: false },
      { unitPriceCents: 125, qty: 1, isGift: false },
    ]
    const result = computeTotals(lines, true, 50)
    expect(result.discountCents).toBe(125)
    expect(result.totalCents).toBe(125)
  })

  it('rounds a discount correctly even when pct/100 is not exactly representable as a float', () => {
    // 35% of 90 is exactly 31.5, which should round to 32. Computing pct/100 first
    // (0.35) loses precision and yields 31.499999999999996, rounding down to 31.
    const result = computeTotals([{ unitPriceCents: 90, qty: 1, isGift: false }], true, 35)
    expect(result.discountCents).toBe(32)
    expect(result.totalCents).toBe(58)
  })

  it('applies no discount when staffDiscount is false, even with a nonzero pct', () => {
    const result = computeTotals([{ unitPriceCents: 1000, qty: 1, isGift: false }], false, 30)
    expect(result).toEqual({ subtotalCents: 1000, giftCents: 0, discountCents: 0, totalCents: 1000 })
  })
})
