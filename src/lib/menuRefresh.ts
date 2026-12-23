/** C12: how often a staff screen reloads the menu. */
export const MENU_REFRESH_MS = 30_000

type Item = { id: string; name: string; available: boolean }

/**
 * After a menu refresh: keep the cart, but drop drinks that were removed or sold out meanwhile,
 * and say which ones, so staff never send an order the server will refuse.
 */
export function reconcileCart<L extends { qty: number }>(
  cart: Record<string, L>,
  previous: Item[],
  next: Item[]
): { cart: Record<string, L>; removed: string[] } {
  const available = new Set(next.filter((item) => item.available).map((item) => item.id))
  const names = new Map([...previous, ...next].map((item) => [item.id, item.name]))
  const kept: Record<string, L> = {}
  const removed: string[] = []
  for (const [id, line] of Object.entries(cart)) {
    if (line.qty <= 0) continue
    if (available.has(id)) kept[id] = line
    else removed.push(names.get(id) ?? 'A drink')
  }
  return removed.length === 0 ? { cart, removed } : { cart: kept, removed }
}
