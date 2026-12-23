'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { checkCart, clearOrderKey, ensureOrderKey, loadCart, orderLinesFor, saveCart, setQty, type CartLine } from '../../../lib/cart'

type MenuItem = {
  id: string
  name: string
  priceCents: number
  available: boolean
}

function formatPrice(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`
}

export function CartPageClient({ slug }: { slug: string }) {
  const router = useRouter()
  const [cart, setCart] = useState<CartLine[]>([])
  const [items, setItems] = useState<MenuItem[]>([])
  const [currency, setCurrency] = useState('EGP')
  const [loading, setLoading] = useState(true)
  // Persisted per slug (B11), not freshly generated per page load: a reload before a
  // successful response arrives must retry under the SAME key, never a different one.
  const [idempotencyKey] = useState(() => ensureOrderKey(slug))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [menuLoadError, setMenuLoadError] = useState(false)
  // E4: ordering closed (the cart is kept), and drinks taken out of the cart, by name.
  const [closed, setClosed] = useState(false)
  const [removedNotice, setRemovedNotice] = useState<string | null>(null)

  const loadMenu = useCallback(() => {
    setLoading(true)
    setMenuLoadError(false)
    fetch(`/api/b/${slug}/menu`)
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((data: { currency: string; orderingOpen: boolean; items: MenuItem[] }) => {
        setItems(data.items)
        setCurrency(data.currency)
        setClosed(!data.orderingOpen)
        const checked = checkCart(loadCart(slug), data.items)
        if (checked.removed.length > 0) {
          saveCart(slug, checked.cart)
          setRemovedNotice(
            `Taken out of your order: ${checked.removed.map((r) => `${r.name} (${r.reason === 'sold out' ? 'sold out' : 'no longer on the menu'})`).join(', ')}.`
          )
        }
        setCart(checked.cart)
      })
      .catch(() => setMenuLoadError(true))
      .finally(() => setLoading(false))
  }, [slug])

  useEffect(() => {
    setCart(loadCart(slug))
    loadMenu()
  }, [slug, loadMenu])

  function updateQty(menuItemId: string, qty: number) {
    const next = setQty(cart, menuItemId, qty)
    setCart(next)
    saveCart(slug, next)
  }

  function itemFor(menuItemId: string): MenuItem | undefined {
    return items.find((item) => item.id === menuItemId)
  }

  const total = cart.reduce((sum, line) => {
    const item = itemFor(line.menuItemId)
    return item ? sum + item.priceCents * line.qty : sum
  }, 0)

  async function handlePlaceOrder() {
    setSubmitting(true)
    setError(null)
    try {
      const response = await fetch(`/api/b/${slug}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotencyKey, lines: orderLinesFor(cart) }),
      })
      const body = await response.json()
      if (response.ok) {
        saveCart(slug, [])
        clearOrderKey(slug)
        router.push(`/o/${body.token}`)
        return
      }
      if (response.status === 409 && body.closed === true) {
        setClosed(true)
      } else if (response.status === 409 && body.menuItemId) {
        setError(`${body.name ?? 'That item'} is no longer available and has been removed from your cart.`)
        updateQty(body.menuItemId, 0)
      } else if (response.status === 409 && typeof body.token === 'string') {
        // This key already names a real order (B4) — almost always THIS retry's own earlier
        // attempt, whose response never arrived. Either way the server has already spoken:
        // go to that order rather than leaving the customer stuck on a dead-end error.
        saveCart(slug, [])
        clearOrderKey(slug)
        router.push(`/o/${body.token}`)
        return
      } else {
        setError(body.error ?? 'Could not place the order. Please try again.')
      }
    } catch {
      setError('Could not place the order. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return <p className="p-6 text-sm text-black/60 dark:text-white/60">Loading…</p>
  }

  if (menuLoadError) {
    return (
      <div className="p-6">
        <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-400">Could not load the menu, so your order cannot be checked yet. Your cart is kept.</p>
        <button type="button" onClick={loadMenu} className="min-h-12 rounded bg-foreground px-4 text-background">
          Try again
        </button>
      </div>
    )
  }

  if (cart.length === 0) {
    return (
      <div className="p-6">
        {removedNotice && <p role="status" className="mb-4 rounded bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{removedNotice}</p>}
        <p className="mb-4 text-sm text-black/60 dark:text-white/60">Your cart is empty.</p>
        <Link href={`/${slug}`} className="underline">
          Back to menu
        </Link>
      </div>
    )
  }

  return (
    <div className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Your order</h1>
      {removedNotice && <p role="status" className="mb-4 rounded bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{removedNotice}</p>}
      {closed && (
        <p role="alert" className="mb-4 rounded bg-black/5 p-3 text-sm font-medium dark:bg-white/10">
          Ordering is closed right now. Your cart is kept, so you can order as soon as it opens again.
        </p>
      )}

      <ul className="mb-6 space-y-3">
        {cart.map((line) => {
          const item = itemFor(line.menuItemId)
          if (!item) return null
          return (
            <li key={line.menuItemId} className="flex items-center justify-between gap-3 rounded border border-black/10 p-3 dark:border-white/10">
              <span className="flex-1">{item.name}</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => updateQty(line.menuItemId, line.qty - 1)}
                  className="h-7 w-7 rounded border border-black/20 dark:border-white/20"
                  aria-label="Decrease quantity"
                >
                  -
                </button>
                <span className="w-6 text-center">{line.qty}</span>
                <button
                  onClick={() => updateQty(line.menuItemId, line.qty + 1)}
                  className="h-7 w-7 rounded border border-black/20 dark:border-white/20"
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>
              <span className="w-24 text-right">{formatPrice(item.priceCents * line.qty, currency)}</span>
            </li>
          )
        })}
      </ul>

      <p className="mb-4 text-sm text-black/60 dark:text-white/60">
        Preview total: {formatPrice(total, currency)} (final total is confirmed when you place the order)
      </p>

      {error && <p className="mb-4 text-sm text-red-700 dark:text-red-400">{error}</p>}

      <button
        onClick={handlePlaceOrder}
        disabled={submitting || cart.length === 0 || closed}
        className="w-full rounded bg-foreground px-4 py-3 text-background disabled:opacity-50"
      >
        {submitting ? 'Placing order…' : 'Place order'}
      </button>
    </div>
  )
}
