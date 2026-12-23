'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { checkCart, clearOrderKey, ensureOrderKey, loadCart, orderLinesFor, saveCart, setQty, type CartLine } from '../../../lib/cart'
import { formatPrice } from '../../../lib/price'
import { accentVars } from '../../../lib/accent'
import { Skeleton } from '../../../components/ui/Skeleton'
import { ErrorState } from '../../../components/ui/ErrorState'
import { EmptyState } from '../../../components/ui/EmptyState'

type MenuItem = {
  id: string
  name: string
  priceCents: number
  available: boolean
}

export function CartPageClient({ slug }: { slug: string }) {
  const router = useRouter()
  const [cart, setCart] = useState<CartLine[]>([])
  const [items, setItems] = useState<MenuItem[]>([])
  const [currency, setCurrency] = useState('EGP')
  const [accentColor, setAccentColor] = useState<string | null>(null)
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
      .then((data: { currency: string; accentColor: string | null; orderingOpen: boolean; items: MenuItem[] }) => {
        setItems(data.items)
        setAccentColor(data.accentColor)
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

  const brand = accentVars(accentColor) as React.CSSProperties
  const backLink = (
    <Link href={`/${slug}`} className="inline-flex min-h-12 items-center gap-1 text-base font-semibold text-accent-strong">
      ← Back to menu
    </Link>
  )

  if (loading) {
    return (
      <main className="mx-auto max-w-2xl p-4">
        <Skeleton lines={3} label="Loading your order" />
      </main>
    )
  }

  if (menuLoadError) {
    return (
      <main className="mx-auto max-w-2xl p-4">
        <ErrorState message="Could not load the menu, so your order cannot be checked yet. Your cart is kept." onRetry={loadMenu} />
      </main>
    )
  }

  if (cart.length === 0) {
    return (
      <main className="brand mx-auto max-w-2xl p-4" style={brand}>
        {backLink}
        {removedNotice && <p role="status" className="my-4 rounded-xl bg-amber-100 p-3 text-base text-amber-950 dark:bg-amber-950 dark:text-amber-100">{removedNotice}</p>}
        <div className="mt-4">
          <EmptyState title="Your cart is empty">Add a drink from the menu.</EmptyState>
        </div>
      </main>
    )
  }

  return (
    <div className="brand min-h-dvh pb-32" style={brand}>
      <main className="mx-auto max-w-2xl p-4 pt-[max(1rem,env(safe-area-inset-top))]">
        {backLink}
        <h1 className="mb-4 mt-2 text-2xl font-bold">Your order</h1>
        {removedNotice && <p role="status" className="mb-4 rounded-xl bg-amber-100 p-3 text-base text-amber-950 dark:bg-amber-950 dark:text-amber-100">{removedNotice}</p>}
        {closed && (
          <p role="alert" className="mb-4 rounded-xl border border-line bg-muted p-3 text-base font-semibold">
            Ordering is closed right now. Your cart is kept, so you can order as soon as it opens again.
          </p>
        )}

        <ul className="mb-4 space-y-3">
          {cart.map((line) => {
            const item = itemFor(line.menuItemId)
            if (!item) return null
            return (
              <li key={line.menuItemId} className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words text-lg font-semibold" dir="auto">{item.name}</span>
                  <span className="shrink-0 text-lg font-semibold">{formatPrice(item.priceCents * line.qty, currency)}</span>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => updateQty(line.menuItemId, line.qty - 1)}
                    className="h-12 w-12 rounded-full border-2 border-line text-2xl font-semibold"
                    aria-label={`One less ${item.name}`}
                  >
                    −
                  </button>
                  <span className="min-w-8 text-center text-xl font-bold" aria-live="polite">{line.qty}</span>
                  <button
                    type="button"
                    onClick={() => updateQty(line.menuItemId, line.qty + 1)}
                    className="h-12 w-12 rounded-full bg-accent text-2xl font-semibold text-accent-fg"
                    aria-label={`One more ${item.name}`}
                  >
                    +
                  </button>
                  <span className="ml-auto text-sm text-ink-soft">{formatPrice(item.priceCents, currency)} each</span>
                </div>
              </li>
            )
          })}
        </ul>

        <p className="flex items-baseline justify-between text-xl font-bold">
          <span>Total</span>
          <span data-testid="cart-total">{formatPrice(total, currency)}</span>
        </p>
        <p className="mt-1 text-sm text-ink-soft">The final total is confirmed when you place the order. You pay at the counter.</p>

        {error && <p role="alert" className="mt-4 text-base text-red-700 dark:text-red-400">{error}</p>}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-page/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <button
          type="button"
          onClick={handlePlaceOrder}
          disabled={submitting || cart.length === 0 || closed}
          className="mx-auto flex min-h-14 w-full max-w-2xl items-center justify-center rounded-2xl bg-accent px-5 text-lg font-bold text-accent-fg shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? 'Placing order…' : `Place order · ${formatPrice(total, currency)}`}
        </button>
      </div>
    </div>
  )
}
