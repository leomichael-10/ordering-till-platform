/** C7: gifts by quantity. A drink in the cart is `qty` cups of which `giftQty` are gifts. */
export type GiftCartLine = { qty: number; giftQty: number }

const MAX_QTY = 99

export function changeCartQty(line: GiftCartLine, delta: number): GiftCartLine {
  const qty = Math.max(0, Math.min(MAX_QTY, line.qty + delta))
  return { qty, giftQty: Math.min(line.giftQty, qty) }
}

export function changeGiftQty(line: GiftCartLine, delta: number): GiftCartLine {
  return { qty: line.qty, giftQty: Math.max(0, Math.min(line.qty, line.giftQty + delta)) }
}

/** The order lines to send: a paid line and a gift line per drink, never an empty one. */
export function cartToOrderLines(cart: Record<string, GiftCartLine>, canGift: boolean): { menuItemId: string; qty: number; isGift: boolean }[] {
  return Object.entries(cart).flatMap(([menuItemId, line]) => {
    const gifts = canGift ? Math.min(line.giftQty, line.qty) : 0
    return [
      { menuItemId, qty: line.qty - gifts, isGift: false },
      { menuItemId, qty: gifts, isGift: true },
    ].filter((l) => l.qty > 0)
  })
}

/** An edited line: an existing one (lineId) or a newly added drink (menuItemId). */
export type GiftDraftLine = { lineId?: string; menuItemId?: string; qty: number; giftQty: number }

export type PatchLine =
  | { lineId: string; qty: number; isGift: boolean }
  | { copyOf: string; qty: number; isGift: boolean }
  | { menuItemId: string; qty: number; isGift: boolean }

/**
 * The PATCH lines for an edit. Part of an existing line turned into gifts becomes a copy of that
 * line (`copyOf`), so the gift keeps the price and name the order was taken with.
 */
export function draftToPatchLines(drafts: GiftDraftLine[]): PatchLine[] {
  return drafts.flatMap((draft): PatchLine[] => {
    const gifts = Math.max(0, Math.min(draft.giftQty, draft.qty))
    const paid = draft.qty - gifts
    if (draft.lineId) {
      if (gifts === 0) return [{ lineId: draft.lineId, qty: draft.qty, isGift: false }]
      if (paid === 0) return [{ lineId: draft.lineId, qty: draft.qty, isGift: true }]
      return [{ lineId: draft.lineId, qty: paid, isGift: false }, { copyOf: draft.lineId, qty: gifts, isGift: true }]
    }
    const menuItemId = draft.menuItemId as string
    return [
      { menuItemId, qty: paid, isGift: false },
      { menuItemId, qty: gifts, isGift: true },
    ].filter((l) => l.qty > 0)
  })
}
