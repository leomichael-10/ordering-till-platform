'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { addItem, cartItemCount, checkCart, loadCart, saveCart, setQty, type CartLine } from '../../lib/cart'
import { currentOrderLines, groupMenu } from '../../lib/menuGroups'
import { formatPrice } from '../../lib/price'
import { accentVars } from '../../lib/accent'
import { Skeleton } from '../../components/ui/Skeleton'
import { ErrorState } from '../../components/ui/ErrorState'
import { EmptyState } from '../../components/ui/EmptyState'
import { Badge } from '../../components/ui/Badge'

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
  accentColor: string | null
  orderingOpen: boolean
  items: MenuItem[]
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
    return (
      <main className="mx-auto max-w-2xl p-4">
        <Skeleton lines={5} label="Loading the menu" />
      </main>
    )
  }

  if (error || !menu) {
    return (
      <main className="mx-auto max-w-2xl p-4">
        <ErrorState
          message={`${error ?? 'Could not load the menu.'} Check your connection.`}
          onRetry={() => {
            setLoading(true)
            loadMenu()
          }}
        />
      </main>
    )
  }

  const brand = accentVars(menu.accentColor) as React.CSSProperties
  const header = (
    <header className="bg-accent px-4 pb-5 pt-[max(1.25rem,env(safe-area-inset-top))] text-accent-fg">
      <div className="mx-auto max-w-2xl">
        <p className="text-sm font-semibold uppercase tracking-wide opacity-90">Order here, pay at the counter</p>
        <h1 className="text-2xl font-bold leading-tight" dir="auto">{menu.businessName}</h1>
      </div>
    </header>
  )

  if (!menu.orderingOpen) {
    return (
      <div className="brand min-h-dvh" style={brand}>
        {header}
        <main className="mx-auto max-w-2xl p-4">
          <EmptyState title="Ordering is closed right now">Check back soon.</EmptyState>
        </main>
      </div>
    )
  }

  const { showPills, groups } = groupMenu(menu.items)
  const current = currentOrderLines(cart, menu.items)
  const count = cartItemCount(cart)

  const total = cart.reduce((sum, line) => {
    const item = menu.items.find((i) => i.id === line.menuItemId)
    return item ? sum + item.priceCents * line.qty : sum
  }, 0)

  return (
    <div className="brand min-h-dvh pb-28" style={brand}>
      {header}

      {showPills && (
        <nav aria-label="Categories" className="sticky top-0 z-20 border-b border-line bg-page/95 backdrop-blur">
          <div className="mx-auto flex max-w-2xl gap-2 overflow-x-auto px-4 py-2">
            {groups.map((group, index) => (
              <a key={group.category} href={`#category-${index}`} className="inline-flex min-h-12 shrink-0 items-center rounded-full border border-line bg-surface px-4 text-base font-semibold text-ink">
                <span dir="auto">{group.category}</span>
              </a>
            ))}
          </div>
        </nav>
      )}

      <main className="mx-auto max-w-2xl px-4 pt-4">
        {removedNotice && (
          <p role="status" className="mb-4 rounded-xl bg-amber-100 p-3 text-base text-amber-950 dark:bg-amber-950 dark:text-amber-100">{removedNotice}</p>
        )}

        {menu.items.length === 0 && <EmptyState title="Nothing on the menu yet">Please ask at the counter.</EmptyState>}

        {current.length > 0 && (
          <section aria-label="Your current order" className="mb-6 rounded-2xl border border-line bg-surface p-4">
            <h2 className="mb-2 text-lg font-semibold">Your current order</h2>
            <ul className="space-y-1 text-base">
              {current.map((line) => (
                <li key={line.menuItemId} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words" dir="auto">{line.qty}× {line.name}</span>
                  <span className="shrink-0">{formatPrice(line.lineCents, menu.currency)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {groups.map((group, index) => (
          <section key={group.category ?? 'menu'} id={`category-${index}`} className="mb-6 scroll-mt-20">
            {group.category && <h2 className="mb-3 text-xl font-bold text-ink" dir="auto">{group.category}</h2>}
            <ul className="grid gap-3 sm:grid-cols-2">
              {group.items.map((item) => {
                const qty = qtyOf(item.id)
                return (
                  <li
                    key={item.id}
                    className={`flex min-h-24 items-center justify-between gap-3 rounded-2xl border bg-surface p-4 shadow-sm ${qty > 0 ? 'border-accent ring-2 ring-accent' : 'border-line'} ${item.available ? '' : 'opacity-60'}`}
                  >
                    <div className="min-w-0">
                      <p className="break-words text-lg font-semibold leading-snug" dir="auto">{item.name}</p>
                      <p className="mt-1 flex items-center gap-2 text-base text-ink-soft">
                        <span>{formatPrice(item.priceCents, menu.currency)}</span>
                        {!item.available && <Badge tone="neutral">Sold out</Badge>}
                      </p>
                    </div>
                    {item.available && (
                      <div className="flex shrink-0 items-center gap-2">
                        {qty > 0 && (
                          <>
                            <button type="button" aria-label={`One less ${item.name}`} onClick={() => update(setQty(cart, item.id, qty - 1))} className="h-12 w-12 rounded-full border-2 border-line text-2xl font-semibold text-ink">
                              −
                            </button>
                            <span className="min-w-6 text-center text-xl font-bold" aria-live="polite">{qty}</span>
                          </>
                        )}
                        <button type="button" aria-label={`One more ${item.name}`} onClick={() => update(addItem(cart, item.id, item.name))} className="h-12 w-12 rounded-full bg-accent text-2xl font-semibold text-accent-fg">
                          +
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </main>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
          <Link
            href={`/${slug}/cart`}
            data-testid="cart-bar"
            className="mx-auto flex min-h-14 max-w-2xl items-center justify-between gap-3 rounded-2xl bg-accent px-5 text-lg font-semibold text-accent-fg shadow-lg"
          >
            <span>
              {count} {count === 1 ? 'item' : 'items'} · {formatPrice(total, menu.currency)}
            </span>
            <span>View cart →</span>
          </Link>
        </div>
      )}
    </div>
  )
}
