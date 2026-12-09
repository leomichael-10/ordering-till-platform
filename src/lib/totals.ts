export type TotalsLine = { unitPriceCents: number; qty: number; isGift: boolean }

export type Totals = {
  subtotalCents: number
  giftCents: number
  discountCents: number
  totalCents: number
}

export function computeTotals(lines: TotalsLine[], staffDiscount: boolean, pct: number): Totals {
  const subtotalCents = lines.reduce((sum, line) => sum + line.unitPriceCents * line.qty, 0)
  const giftCents = lines.filter((line) => line.isGift).reduce((sum, line) => sum + line.unitPriceCents * line.qty, 0)
  const discountCents = staffDiscount ? Math.round((pct / 100) * (subtotalCents - giftCents)) : 0
  const totalCents = subtotalCents - giftCents - discountCents
  return { subtotalCents, giftCents, discountCents, totalCents }
}
