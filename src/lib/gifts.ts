/**
 * Gifts between the businesses at the event. An order above GIFT_MIN_CENTS that was paid and
 * handed over at one of them earns one gift at each of the others. Safe to import in client code.
 */

/** The order must be ABOVE this (100 EGP). */
export const GIFT_MIN_CENTS = 10_000

export type GiftOffer = {
  gift: string
  /** What the new order must contain, or null when the gift needs no order (the wheel). */
  needs: { text: string; itemIncludes: string } | null
  /** The menu item that is given, or null when it is not on the menu. */
  itemName: string | null
}

export const GIFT_OFFERS: Record<string, GiftOffer> = {
  'logma-hilwa': { gift: 'لفّة مجانية على العجلة', needs: null, itemName: null },
  'morabba3-9': {
    gift: '3 أجنحة مجاناً',
    needs: { text: 'لما تطلب برجر سماش تربل', itemIncludes: 'تربل' },
    itemName: 'أجنحة دجاج - 3 قطع',
  },
  choco: {
    gift: 'شاي بالحليب مجاناً',
    needs: { text: 'لما تطلب أي زلابية', itemIncludes: 'زلابية' },
    itemName: 'شاي بالحليب',
  },
}

export function giftOfferFor(slug: string): GiftOffer | null {
  return Object.hasOwn(GIFT_OFFERS, slug) ? GIFT_OFFERS[slug] : null
}

export function giftState(order: { slug: string; status: string; totalCents: number; collectedAt: Date | string | null }): 'none' | 'later' | 'ready' {
  if (!giftOfferFor(order.slug) || order.totalCents <= GIFT_MIN_CENTS || order.status === 'CANCELLED') return 'none'
  return order.status === 'PAID' && order.collectedAt ? 'ready' : 'later'
}

/** The required item must be bought: a line that is itself a gift does not count. */
export function giftConditionMet(offer: GiftOffer, lines: { nameSnapshot: string; isGift: boolean }[]): boolean {
  const needs = offer.needs
  return !needs || lines.some((line) => !line.isGift && line.nameSnapshot.includes(needs.itemIncludes))
}

/** Egyptian or foreign, typed in Western or Arabic digits. Returns null when it is not a phone number. */
export function normalizePhone(input: string): string | null {
  const western = input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s().\-‎‏‪-‮]/g, '')
    .replace(/^00/, '+')
  if (!/^\+?\d{8,15}$/.test(western)) return null
  return /^01[0125]\d{8}$/.test(western) ? `+2${western}` : western
}

type PatchLine = { lineId?: string; menuItemId?: string; copyOf?: string; qty: number; isGift: boolean }

/**
 * The order's lines with one free item: an item the customer already chose becomes free,
 * otherwise it is added.
 */
export function linesWithGift(
  lines: { id: string; menuItemId: string | null; qty: number; isGift: boolean }[],
  giftItemId: string
): PatchLine[] {
  const chosen = lines.find((line) => line.menuItemId === giftItemId && !line.isGift)
  const result: PatchLine[] = []
  for (const line of lines) {
    if (line !== chosen) result.push({ lineId: line.id, qty: line.qty, isGift: line.isGift })
    else if (line.qty === 1) result.push({ lineId: line.id, qty: 1, isGift: true })
    else result.push({ lineId: line.id, qty: line.qty - 1, isGift: false }, { copyOf: line.id, qty: 1, isGift: true })
  }
  if (!chosen) result.push({ menuItemId: giftItemId, qty: 1, isGift: true })
  return result
}

// The gifts this phone holds, newest first. Only the long tokens are kept, no name or number.
export const HELD_GIFTS_KEY = 'gift-claims'
export const MAX_HELD_GIFTS = 6

export function readHeldGifts(raw: string | null): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string').slice(0, MAX_HELD_GIFTS) : []
  } catch {
    return []
  }
}
