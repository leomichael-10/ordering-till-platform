'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { addItem, cartItemCount, loadCart, reconcileCart, saveCart, type CartLine } from '../../lib/cart'

type MenuItem = {
  id: string
  name: string
  category: string | null
  priceCents: number
  available: boolean
}

type MenuResponse = {
  businessName: string
  currency: string
  orderingOpen: boolean
  items: MenuItem[]
}

function formatPrice(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`
}

export function MenuPageClient({ slug }: { slug: string }) {
  const [menu, setMenu] = useState<MenuResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cart, setCart] = useState<CartLine[]>([])

  useEffect(() => {
    setCart(loadCart(slug))
    fetch(`/api/b/${slug}/menu`)
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((data: MenuResponse) => {
        setMenu(data)
        setCart((current) => {
          const reconciled = reconcileCart(current, new Set(data.items.map((item) => item.id)))
          if (reconciled.length !== current.length) saveCart(slug, reconciled)
          return reconciled
        })
      })
      .catch(() => setError('Could not load the menu.'))
      .finally(() => setLoading(false))
  }, [slug])

  function handleAdd(menuItemId: string) {
    const next = addItem(cart, menuItemId)
    setCart(next)
    saveCart(slug, next)
  }

  if (loading) {
    return <p className="p-6 text-sm text-black/60 dark:text-white/60">Loading…</p>
  }

  if (error || !menu) {
    return <p className="p-6 text-sm text-red-700 dark:text-red-400">{error ?? 'Could not load the menu.'}</p>
  }

  if (!menu.orderingOpen) {
    return (
      <div className="p-6">
        <h1 className="mb-2 text-xl font-semibold">{menu.businessName}</h1>
        <p className="text-sm text-black/60 dark:text-white/60">Ordering is closed right now. Check back soon.</p>
      </div>
    )
  }

  const byCategory = new Map<string, MenuItem[]>()
  for (const item of menu.items) {
    const key = item.category ?? 'Other'
    byCategory.set(key, [...(byCategory.get(key) ?? []), item])
  }

  const total = cart.reduce((sum, line) => {
    const item = menu.items.find((i) => i.id === line.menuItemId)
    return item ? sum + item.priceCents * line.qty : sum
  }, 0)

  return (
    <div className="pb-24">
      <div className="p-6">
        <h1 className="mb-4 text-xl font-semibold">{menu.businessName}</h1>
        {[...byCategory.entries()].map(([category, items]) => (
          <div key={category} className="mb-6">
            <h2 className="mb-2 text-sm font-medium text-black/60 dark:text-white/60">{category}</h2>
            <ul className="space-y-2">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    disabled={!item.available}
                    onClick={() => handleAdd(item.id)}
                    className={`flex w-full items-center justify-between rounded border border-black/10 p-3 text-left dark:border-white/10 ${
                      item.available ? '' : 'opacity-40'
                    }`}
                  >
                    <span>
                      {item.name}
                      {!item.available && <span className="ml-2 text-xs">(sold out)</span>}
                    </span>
                    <span>{formatPrice(item.priceCents, menu.currency)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {cartItemCount(cart) > 0 && (
        <Link
          href={`/${slug}/cart`}
          className="fixed inset-x-0 bottom-0 flex items-center justify-between bg-foreground px-6 py-4 text-background"
        >
          <span>{cartItemCount(cart)} item(s)</span>
          <span>{formatPrice(total, menu.currency)} — View cart</span>
        </Link>
      )}
    </div>
  )
}
