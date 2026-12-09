export type CartLine = { menuItemId: string; qty: number }

export function addItem(cart: CartLine[], menuItemId: string): CartLine[] {
  const existing = cart.find((line) => line.menuItemId === menuItemId)
  if (existing) {
    return cart.map((line) => (line.menuItemId === menuItemId ? { ...line, qty: line.qty + 1 } : line))
  }
  return [...cart, { menuItemId, qty: 1 }]
}

export function setQty(cart: CartLine[], menuItemId: string, qty: number): CartLine[] {
  if (qty <= 0) {
    return cart.filter((line) => line.menuItemId !== menuItemId)
  }
  return cart.map((line) => (line.menuItemId === menuItemId ? { ...line, qty } : line))
}

export function cartItemCount(cart: CartLine[]): number {
  return cart.reduce((sum, line) => sum + line.qty, 0)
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
