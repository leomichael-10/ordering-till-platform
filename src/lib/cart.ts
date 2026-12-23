// `name` is kept so a drink that later leaves the menu can still be named to the customer (E4).
export type CartLine = { menuItemId: string; qty: number; name?: string }

// Must match isValidCartLine's qty ceiling in src/lib/placeOrder.ts: without this cap a
// customer who taps "add" (or "+") enough times builds a cart the server will reject outright
// at checkout, with no way to see or fix which line is over the limit.
const MAX_LINE_QTY = 99

export function addItem(cart: CartLine[], menuItemId: string, name?: string): CartLine[] {
  const existing = cart.find((line) => line.menuItemId === menuItemId)
  if (existing) {
    return cart.map((line) =>
      line.menuItemId === menuItemId ? { ...line, qty: Math.min(line.qty + 1, MAX_LINE_QTY) } : line
    )
  }
  return [...cart, name === undefined ? { menuItemId, qty: 1 } : { menuItemId, qty: 1, name }]
}

/**
 * E4: drops drinks that left the menu or sold out since they were added, and names them, so
 * the customer sees what changed instead of a cart that quietly shrank.
 */
export function checkCart(
  cart: CartLine[],
  items: { id: string; name: string; available: boolean }[]
): { cart: CartLine[]; removed: { name: string; reason: 'removed' | 'sold out' }[] } {
  const byId = new Map(items.map((item) => [item.id, item]))
  const kept: CartLine[] = []
  const removed: { name: string; reason: 'removed' | 'sold out' }[] = []
  for (const line of cart) {
    const item = byId.get(line.menuItemId)
    if (!item) removed.push({ name: line.name ?? 'A drink', reason: 'removed' })
    else if (!item.available) removed.push({ name: item.name, reason: 'sold out' })
    else kept.push(line)
  }
  return { cart: kept, removed }
}

/** What the server is sent: only the drink and the quantity. */
export function orderLinesFor(cart: CartLine[]): { menuItemId: string; qty: number }[] {
  return cart.map(({ menuItemId, qty }) => ({ menuItemId, qty }))
}

export function setQty(cart: CartLine[], menuItemId: string, qty: number): CartLine[] {
  if (qty <= 0) {
    return cart.filter((line) => line.menuItemId !== menuItemId)
  }
  const clamped = Math.min(qty, MAX_LINE_QTY)
  return cart.map((line) => (line.menuItemId === menuItemId ? { ...line, qty: clamped } : line))
}

export function cartItemCount(cart: CartLine[]): number {
  return cart.reduce((sum, line) => sum + line.qty, 0)
}

/**
 * Drops lines for menu items that no longer resolve against the live menu (archived, deleted,
 * or from before the current event). Without this, a cart restored from localStorage can look
 * empty on screen (nothing resolves to render) while "Place order" stays enabled and still
 * submits the stale ids.
 */
export function reconcileCart(cart: CartLine[], validMenuItemIds: ReadonlySet<string>): CartLine[] {
  return cart.filter((line) => validMenuItemIds.has(line.menuItemId))
}

export function loadCart(slug: string): CartLine[] {
  try {
    const raw = localStorage.getItem(`cart:${slug}`)
    return raw ? (JSON.parse(raw) as CartLine[]) : []
  } catch {
    return []
  }
}

export function saveCart(slug: string, cart: CartLine[]): void {
  try {
    localStorage.setItem(`cart:${slug}`, JSON.stringify(cart))
  } catch {
    // localStorage unavailable (private browsing, quota) — cart just won't persist across reloads
  }
}

/**
 * The idempotency key for this slug's not-yet-placed order (B11: "a retry never makes two
 * orders"). Persisted rather than generated fresh per page load: a customer whose "Place
 * order" tap succeeded on the server but whose response never arrived (a dropped connection,
 * a reload before it returned) must retry with the SAME key, or the server has no way to tell
 * the retry apart from a second, genuine order for the same cart.
 */
export function ensureOrderKey(slug: string): string {
  try {
    const existing = localStorage.getItem(`orderKey:${slug}`)
    if (existing) return existing
    const key = crypto.randomUUID()
    localStorage.setItem(`orderKey:${slug}`, key)
    return key
  } catch {
    // localStorage unavailable — fall back to a key that is at least stable for this page load.
    return crypto.randomUUID()
  }
}

/** Called once an order under this key has actually been placed, so the NEXT order this
 *  customer starts (an empty cart, items added fresh) gets a key of its own. */
export function clearOrderKey(slug: string): void {
  try {
    localStorage.removeItem(`orderKey:${slug}`)
  } catch {
    // ignore
  }
}
