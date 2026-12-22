'use client'

import { useEffect, useMemo, useState } from 'react'
import { formatPrice, type StaffOrder } from './format'

type MenuItem = { id: string; name: string; category: string | null; priceCents: number; available: boolean }

/**
 * Menu + cart for staff who take the cash themselves (waiters at tables, the cashier at the
 * counter). "Cash taken" creates the order already PAID, stamped with the signed-in person.
 */
type CartLine = { qty: number; isGift: boolean }

export function OrderPad({
  slug,
  currency,
  onPlaced,
  compact = false,
  canGift = false,
}: {
  slug: string
  currency: string
  onPlaced: (order: StaffOrder) => void
  compact?: boolean
  /** Only a cashier or owner may gift a line; a waiter never sees the control. */
  canGift?: boolean
}) {
  const [items, setItems] = useState<MenuItem[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cart, setCart] = useState<Record<string, CartLine>>({})
  const [staffDiscount, setStaffDiscount] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // One key per cart, so a double tap or a retry after a dropped connection never makes two orders.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())

  async function loadMenu() {
    try {
      const response = await fetch(`/api/b/${slug}/menu`)
      if (!response.ok) throw new Error()
      const body = (await response.json()) as { items: MenuItem[] }
      setItems(body.items)
      setLoadError(null)
    } catch {
      setLoadError('Could not load the menu. Check the connection.')
    }
  }

  useEffect(() => {
    loadMenu()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  const lines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, line]) => line.qty > 0)
        .map(([menuItemId, line]) => ({ menuItemId, qty: line.qty, isGift: canGift && line.isGift })),
    [cart, canGift]
  )
  const giftCents = lines.reduce(
    (sum, line) => sum + (line.isGift ? (items.find((i) => i.id === line.menuItemId)?.priceCents ?? 0) * line.qty : 0),
    0
  )
  const subtotal =
    lines.reduce((sum, line) => sum + (items.find((i) => i.id === line.menuItemId)?.priceCents ?? 0) * line.qty, 0) - giftCents

  function change(itemId: string, delta: number) {
    setCart((current) => {
      const existing = current[itemId]
      const qty = Math.max(0, Math.min(99, (existing?.qty ?? 0) + delta))
      return { ...current, [itemId]: { qty, isGift: existing?.isGift ?? false } }
    })
  }

  function toggleGift(itemId: string) {
    setCart((current) => {
      const existing = current[itemId]
      if (!existing || existing.qty === 0) return current
      return { ...current, [itemId]: { ...existing, isGift: !existing.isGift } }
    })
  }

  async function placeOrder() {
    if (lines.length === 0 || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const response = await fetch('/api/staff/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, idempotencyKey, lines, staffDiscount }),
      })
      const body = await response.json()
      if (response.status === 201) {
        setCart({})
        setStaffDiscount(false)
        setIdempotencyKey(crypto.randomUUID())
        onPlaced(body as StaffOrder)
      } else {
        setError(body.error ?? 'Could not place the order')
        if (response.status === 409) loadMenu()
      }
    } catch {
      setError('No connection. The order was not saved yet. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const categories = Array.from(new Set(items.map((item) => item.category ?? 'Menu')))

  return (
    <div>
      {loadError && <p className="mb-3 rounded bg-red-100 p-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{loadError}</p>}
      {categories.map((category) => (
        <section key={category} className="mb-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-black/50 dark:text-white/50">{category}</h3>
          <ul className={compact ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
            {items
              .filter((item) => (item.category ?? 'Menu') === category)
              .map((item) => (
                <li key={item.id} className={`flex items-center gap-2 rounded border border-black/10 p-2 dark:border-white/15 ${item.available ? '' : 'opacity-40'}`}>
                  <button
                    type="button"
                    disabled={!item.available}
                    onClick={() => change(item.id, 1)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate font-medium">{item.name}</span>
                    <span className="text-sm text-black/60 dark:text-white/60">
                      {item.available ? formatPrice(item.priceCents, currency) : 'Sold out'}
                    </span>
                  </button>
                  {(cart[item.id]?.qty ?? 0) > 0 && (
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => change(item.id, -1)} className="h-9 w-9 rounded bg-black/10 text-lg dark:bg-white/15" aria-label={`One less ${item.name}`}>
                        −
                      </button>
                      <span className="w-6 text-center font-semibold">{cart[item.id].qty}</span>
                      <button type="button" onClick={() => change(item.id, 1)} className="h-9 w-9 rounded bg-black/10 text-lg dark:bg-white/15" aria-label={`One more ${item.name}`}>
                        +
                      </button>
                      {canGift && (
                        <button
                          type="button"
                          onClick={() => toggleGift(item.id)}
                          aria-pressed={cart[item.id].isGift}
                          className={`rounded px-2 py-1 text-xs font-semibold ${
                            cart[item.id].isGift ? 'bg-amber-500 text-white' : 'bg-black/10 text-black/60 dark:bg-white/15 dark:text-white/60'
                          }`}
                        >
                          Gift
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
          </ul>
        </section>
      ))}

      <label className="mb-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={staffDiscount} onChange={(e) => setStaffDiscount(e.target.checked)} />
        Staff discount
      </label>

      {giftCents > 0 && (
        <p className="mb-3 text-sm text-amber-600 dark:text-amber-400">Gift: {formatPrice(giftCents, currency)} off</p>
      )}

      {error && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-400">{error}</p>}

      <button
        type="button"
        onClick={placeOrder}
        disabled={lines.length === 0 || submitting}
        className="w-full rounded bg-emerald-600 px-4 py-4 text-lg font-semibold text-white disabled:opacity-40"
      >
        {submitting
          ? 'Saving…'
          : lines.length === 0
            ? 'Tap drinks to add them'
            : `Cash taken · ${formatPrice(subtotal, currency)}${staffDiscount ? ' before discount' : ''}`}
      </button>
    </div>
  )
}
