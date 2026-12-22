export type CartLine = { menuItemId: string; qty: number }

// Must match isValidCartLine's qty ceiling in src/lib/placeOrder.ts: without this cap a
// customer who taps "add" (or "+") enough times builds a cart the server will reject outright
// at checkout, with no way to see or fix which line is over the limit.
const MAX_LINE_QTY = 99

export function addItem(cart: CartLine[], menuItemId: string): CartLine[] {
  const existing = cart.find((line) => line.menuItemId === menuItemId)
  if (existing) {
    return cart.map((line) =>
      line.menuItemId === menuItemId ? { ...line, qty: Math.min(line.qty + 1, MAX_LINE_QTY) } : line
    )
  }
  return [...cart, { menuItemId, qty: 1 }]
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
