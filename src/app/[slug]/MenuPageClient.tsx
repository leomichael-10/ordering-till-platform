'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { addItem, cartItemCount, checkCart, loadCart, saveCart, setQty, type CartLine } from '../../lib/cart'
import { currentOrderLines, groupMenu } from '../../lib/menuGroups'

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
  const [removedNotice, setRemovedNotice] = useState<string | null>(null)

  const loadMenu = useCallback(() => {
    fetch(`/api/b/${slug}/menu`)
      .then((response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((data: MenuResponse) => {
        setMenu(data)
        setError(null)
        // E4: a drink that left the menu or sold out is taken out of the cart, by name.
        const checked = checkCart(loadCart(slug), data.items)
        if (checked.removed.length > 0) {
          saveCart(slug, checked.cart)
          setRemovedNotice(
            `Taken out of your order: ${checked.removed.map((r) => `${r.name} (${r.reason === 'sold out' ? 'sold out' : 'no longer on the menu'})`).join(', ')}.`
          )
        }
        setCart(checked.cart)
      })
      .catch(() => setError('Could not load the menu.'))
      .finally(() => setLoading(false))
  }, [slug])

  useEffect(() => {
    setCart(loadCart(slug))
    loadMenu()
    // E3: fresh prices and sold-out drinks whenever the customer comes back to this tab.
    const onFocus = () => {
      if (document.visibilityState === 'visible') loadMenu()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [slug, loadMenu])

  function update(next: CartLine[]) {
    setCart(next)
    saveCart(slug, next)
  }
  const qtyOf = (menuItemId: string) => cart.find((line) => line.menuItemId === menuItemId)?.qty ?? 0

  if (loading) {
    return <p className="p-6 text-sm text-black/60 dark:text-white/60">Loading…</p>
  }

  if (error || !menu) {
    return (
      <div className="p-6">
        <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-400">{error ?? 'Could not load the menu.'} Check your connection.</p>
        <button type="button" onClick={() => { setLoading(true); loadMenu() }} className="min-h-12 rounded bg-foreground px-4 text-background">
          Try again
        </button>
      </div>
    )
  }

  if (!menu.orderingOpen) {
    return (
      <div className="p-6">
        <h1 className="mb-2 text-xl font-semibold">{menu.businessName}</h1>
        <p className="text-sm text-black/60 dark:text-white/60">Ordering is closed right now. Check back soon.</p>
      </div>
    )
  }

  const { showPills, groups } = groupMenu(menu.items)
  const current = currentOrderLines(cart, menu.items)

  const total = cart.reduce((sum, line) => {
    const item = menu.items.find((i) => i.id === line.menuItemId)
    return item ? sum + item.priceCents * line.qty : sum
  }, 0)

  return (
    <div className="pb-24">
      <div className="p-6">
        <h1 className="mb-4 text-xl font-semibold" dir="auto">{menu.businessName}</h1>

        {showPills && (
          <nav aria-label="Categories" className="sticky top-0 z-10 -mx-6 mb-4 flex gap-2 overflow-x-auto bg-background px-6 py-2">
            {groups.map((group, index) => (
              <a key={group.category} href={`#category-${index}`} className="shrink-0 rounded-full border border-black/15 px-4 py-2 text-sm dark:border-white/20" dir="auto">
                {group.category}
              </a>
            ))}
          </nav>
        )}

        {removedNotice && (
          <p role="status" className="mb-4 rounded bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">{removedNotice}</p>
        )}

        {current.length > 0 && (
          <section aria-label="Your current order" className="mb-6 rounded border border-black/10 p-3 dark:border-white/10">
            <h2 className="mb-2 font-semibold">Your current order</h2>
            <ul className="space-y-1 text-sm">
              {current.map((line) => (
                <li key={line.menuItemId} className="flex justify-between gap-3">
                  <span dir="auto">{line.qty}× {line.name}</span>
                  <span>{formatPrice(line.lineCents, menu.currency)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {groups.map((group, index) => (
          <section key={group.category ?? 'menu'} id={`category-${index}`} className="mb-6 scroll-mt-16">
            {group.category && <h2 className="mb-2 text-sm font-medium text-black/60 dark:text-white/60" dir="auto">{group.category}</h2>}
            <ul className="space-y-2">
              {group.items.map((item) => {
                const qty = qtyOf(item.id)
                return (
                  <li key={item.id} className={`flex items-center justify-between gap-3 rounded border border-black/10 p-3 dark:border-white/10 ${item.available ? '' : 'opacity-40'}`}>
                    <span className="min-w-0">
                      <span className="block" dir="auto">{item.name}</span>
                      <span className="text-sm text-black/60 dark:text-white/60">
                        {formatPrice(item.priceCents, menu.currency)}
                        {!item.available && ' · sold out'}
                      </span>
                    </span>
                    {item.available && (
                      <span className="flex shrink-0 items-center gap-2">
                        {qty > 0 && (
                          <>
                            <button type="button" aria-label={`One less ${item.name}`} onClick={() => update(setQty(cart, item.id, qty - 1))} className="h-12 w-12 rounded-full border border-black/20 text-xl dark:border-white/20">
                              −
                            </button>
                            <span className="w-6 text-center font-semibold" aria-live="polite">{qty}</span>
                          </>
                        )}
                        <button type="button" aria-label={`One more ${item.name}`} onClick={() => update(addItem(cart, item.id, item.name))} className="h-12 w-12 rounded-full bg-foreground text-xl text-background">
                          +
                        </button>
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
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
