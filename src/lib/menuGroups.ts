type Item = { id: string; name: string; category: string | null; priceCents: number; available: boolean }

/**
 * E3: menu sections. Category pills only when there are 2 or more categories; no heading at all
 * when no drink has a category; drinks without one go under "Other", last.
 */
export function groupMenu<T extends Item>(items: T[]): { showPills: boolean; groups: { category: string | null; items: T[] }[] } {
  const named = new Map<string, T[]>()
  const other: T[] = []
  for (const item of items) {
    if (item.category) named.set(item.category, [...(named.get(item.category) ?? []), item])
    else other.push(item)
  }
  if (named.size === 0) return { showPills: false, groups: [{ category: null, items }] }
  const groups: { category: string | null; items: T[] }[] = [...named.entries()].map(([category, list]) => ({ category, items: list }))
  if (other.length > 0) groups.push({ category: 'Other', items: other })
  return { showPills: groups.length >= 2, groups }
}

/** E3: "Your current order" — the cart with names and line totals. */
export function currentOrderLines(cart: { menuItemId: string; qty: number }[], items: Item[]) {
  return cart.flatMap((line) => {
    const item = items.find((i) => i.id === line.menuItemId)
    return item ? [{ menuItemId: item.id, name: item.name, qty: line.qty, lineCents: item.priceCents * line.qty }] : []
  })
}
