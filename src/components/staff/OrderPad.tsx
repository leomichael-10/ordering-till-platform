'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { formatPrice, type StaffOrder } from './format'
import { removeQueuedOrder, requestPersistentStorage, saveQueuedOrder } from '../../lib/offline/queue'
import { loadSnapshot, saveSnapshot } from '../../lib/offline/snapshot'
import { generateDeviceCode } from '../../lib/offline/deviceCode'
import { computeTotals } from '../../lib/totals'
import { ChangeCalculator } from './ChangeCalculator'
import { MENU_REFRESH_MS, reconcileCart } from '../../lib/menuRefresh'
import { cartToOrderLines, changeCartQty, changeGiftQty, type GiftCartLine } from '../../lib/giftSplit'

type MenuItem = { id: string; name: string; category: string | null; priceCents: number; available: boolean }

/**
 * Menu + cart for staff taking an order (a waiter at a table, the cashier/owner at the
 * counter). A counter order is paid on the spot and created PAID; a waiter's table order is
 * sent unpaid (PLACED) and settled with the cashier later.
 */

export function OrderPad({
  slug,
  currency,
  onPlaced,
  compact = false,
  canGift = false,
  immediatePay = true,
  takenByName,
  takenByUserId,
  onLocalTicketReady,
}: {
  slug: string
  currency: string
  onPlaced: (order: StaffOrder) => void
  compact?: boolean
  /** Only a cashier or owner may gift a line; a waiter never sees the control. */
  canGift?: boolean
  /** Counter orders (cashier/owner) are paid on the spot; a waiter's table order is sent unpaid. */
  immediatePay?: boolean
  /** The signed-in staff member's display name, for a locally-printed ticket's "Counter: ..." line. */
  takenByName?: string
  /** Whoever is signed in right now. Carried with the order into the queue and every resend,
   *  so if this device is later signed in as someone else before the order ever reaches the
   *  server, the server holds it rather than sending it under the wrong name (B9). */
  takenByUserId?: string
  /** A till laptop passes this to print a counter order's ticket on itself at once, from the
   *  device's own numbers, with no need to wait for the server or for another till's poll
   *  (B8). Only called for an immediatePay order, and only once per submission. */
  onLocalTicketReady?: (order: StaffOrder) => void
}) {
  const [items, setItems] = useState<MenuItem[]>([])
  const [eventId, setEventId] = useState<string | null>(null)
  const [codePrefix, setCodePrefix] = useState<string | null>(null)
  const [staffDiscountPct, setStaffDiscountPct] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cart, setCart] = useState<Record<string, GiftCartLine>>({})
  const [staffDiscount, setStaffDiscount] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // One key per cart, so a double tap or a retry after a dropped connection never makes two orders.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  // C12: drinks dropped from the cart by a menu refresh (removed or sold out meanwhile).
  const [removedNotice, setRemovedNotice] = useState<string | null>(null)
  const itemsRef = useRef<MenuItem[]>([])
  const cartRef = useRef<Record<string, GiftCartLine>>({})
  useEffect(() => {
    cartRef.current = cart
  }, [cart])

  async function loadMenu() {
    const snapshotKey = `menu:${slug}`
    try {
      const [response, pricingResponse] = await Promise.all([
        fetch(`/api/b/${slug}/menu`),
        fetch(`/api/staff/pricing?slug=${encodeURIComponent(slug)}`),
      ])
      if (!response.ok || !pricingResponse.ok) throw new Error()
      const menu = (await response.json()) as { items: MenuItem[]; eventId: string | null; codePrefix: string }
      // The discount % is staff-only, so it comes from its own endpoint (C6).
      const { staffDiscountPct } = (await pricingResponse.json()) as { staffDiscountPct: number }
      const body = { ...menu, staffDiscountPct }
      const previous = itemsRef.current
      itemsRef.current = body.items
      const reconciled = reconcileCart(cartRef.current, previous, body.items)
      if (reconciled.removed.length > 0) {
        cartRef.current = reconciled.cart
        setCart(reconciled.cart)
        setRemovedNotice(`No longer available, removed from this order: ${reconciled.removed.join(', ')}.`)
      }
      setItems(body.items)
      setEventId(body.eventId)
      setCodePrefix(body.codePrefix)
      setStaffDiscountPct(body.staffDiscountPct)
      setLoadError(null)
      await saveSnapshot(snapshotKey, {
        items: body.items, eventId: body.eventId, codePrefix: body.codePrefix, staffDiscountPct: body.staffDiscountPct,
      })
    } catch {
      const snapshot = await loadSnapshot<{
        items: MenuItem[]
        eventId: string | null
        codePrefix: string
        staffDiscountPct: number
      }>(snapshotKey)
      if (snapshot) {
        itemsRef.current = snapshot.data.items
        setItems(snapshot.data.items)
        setEventId(snapshot.data.eventId)
        setCodePrefix(snapshot.data.codePrefix)
        setStaffDiscountPct(snapshot.data.staffDiscountPct)
        setLoadError(`Offline — showing the menu saved at ${new Date(snapshot.savedAt).toLocaleTimeString()}.`)
      } else {
        setLoadError('Could not load the menu. Check the connection.')
      }
    }
  }

  useEffect(() => {
    loadMenu()
    // C12: keep the menu fresh (prices, sold out) without touching the cart.
    const timer = setInterval(loadMenu, MENU_REFRESH_MS)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug])

  // So a dropped connection mid-shift never costs the device its ability to keep the queue.
  useEffect(() => {
    requestPersistentStorage()
  }, [])

  // C7: each drink is a paid line and a gift line, e.g. 2 paid lattes and 1 gift latte.
  const lines = useMemo(() => cartToOrderLines(cart, canGift), [cart, canGift])
  // The exact cash, from the same computeTotals() the server uses (C6) — never "before discount".
  const totals = computeTotals(
    lines.map((line) => ({ unitPriceCents: items.find((i) => i.id === line.menuItemId)?.priceCents ?? 0, qty: line.qty, isGift: line.isGift })),
    staffDiscount,
    staffDiscount ? staffDiscountPct : 0
  )

  function change(itemId: string, delta: number) {
    setCart((current) => ({ ...current, [itemId]: changeCartQty(current[itemId] ?? { qty: 0, giftQty: 0 }, delta) }))
  }

  function changeGift(itemId: string, delta: number) {
    setCart((current) => (current[itemId] ? { ...current, [itemId]: changeGiftQty(current[itemId], delta) } : current))
  }

  async function placeOrder() {
    if (lines.length === 0 || submitting) return
    setSubmitting(true)
    setError(null)
    const takenAt = new Date().toISOString()
    // Denormalized so an unsent order can still show its items by name (B6) with no menu
    // fetch — the queue only ever sends {menuItemId, qty, isGift} on to the server (below).
    const linesWithNames = lines.map((line) => {
      const item = items.find((i) => i.id === line.menuItemId)
      return { ...line, nameSnapshot: item?.name ?? '', unitPriceCents: item?.priceCents ?? 0 }
    })

    // A counter order prints on this laptop without waiting for another till's poll (B8): from
    // the server's answer when it accepts the order, or from the device's own numbers at once
    // if the connection fails. Never for an order the server refused (C6: nothing was saved).
    const printingLocally = immediatePay && Boolean(onLocalTicketReady) && codePrefix !== null
    const requestedCode = printingLocally ? `${codePrefix}-${generateDeviceCode()}` : undefined
    const localTicket: StaffOrder | null = printingLocally && requestedCode ? {
        id: `local-${idempotencyKey}`,
        token: '',
        code: requestedCode,
        eventId: eventId ?? '',
        eventName: '',
        status: 'PAID',
        version: 0,
        staffDiscount,
        subtotalCents: totals.subtotalCents,
        giftCents: totals.giftCents,
        discountCents: totals.discountCents,
        totalCents: totals.totalCents,
        offlineTotalCents: null,
        arrivedLate: false,
        note: null,
        lines: linesWithNames.map((l, i) => ({ id: `local-${i}`, menuItemId: l.menuItemId, nameSnapshot: l.nameSnapshot, unitPriceCents: l.unitPriceCents, qty: l.qty, isGift: l.isGift })),
        takenBy: takenByName ? { name: takenByName, role: 'CASHIER' } : null,
        placedAt: takenAt,
        paidAt: takenAt,
        printedAt: null,
        collectedAt: null,
        collectedBy: null,
        cancelledAt: null,
        cancelledBy: null,
        cancelReason: null,
      } : null

    // Saved on the device before anything is sent, so a dropped connection never loses it.
    // Its result is checked below: if this did NOT actually persist (no IndexedDB, or the
    // write itself failed), the order is never claimed as "saved, will send automatically"
    // unless the live request right below succeeds on its own (B8 review point 7).
    const savedLocally = await saveQueuedOrder({
      idempotencyKey, slug, lines: linesWithNames, staffDiscount, queuedAt: takenAt,
      eventId: eventId ?? undefined, offlineTotalCents: totals.totalCents,
      ...(requestedCode ? { requestedCode, printedLocally: true } : {}),
      ...(takenByUserId ? { takenByUserId } : {}),
    })
    try {
      const response = await fetch('/api/staff/orders', {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug, idempotencyKey, lines, staffDiscount, takenAt,
          ...(eventId ? { eventId } : {}), offlineTotalCents: totals.totalCents, expectedTotalCents: totals.totalCents,
          ...(requestedCode ? { requestedCode } : {}),
          ...(takenByUserId ? { takenByUserId } : {}),
        }),
      })
      const body = await response.json()
      if (response.status === 401) {
        // C12: signed out. The order stays saved on this device and sends after sign-in.
        setCart({})
        setStaffDiscount(false)
        setIdempotencyKey(crypto.randomUUID())
        setError('Signed out. The order is saved on this device and will send after you sign in.')
        return
      }
      await removeQueuedOrder(idempotencyKey)
      if (response.status === 201) {
        setCart({})
        setStaffDiscount(false)
        setIdempotencyKey(crypto.randomUUID())
        onPlaced(body as StaffOrder)
        if (localTicket) onLocalTicketReady?.(body as StaffOrder)
        if (requestedCode) {
          // Already printed above, from this device's own numbers — silently claim the print
          // job so the normal auto-print queue (this laptop or another) never prints it again.
          fetch(`/api/till/orders/${body.id}/printed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ slug }),
          }).catch(() => {})
        }
      } else {
        setError(
          typeof body.totalCents === 'number'
            ? `The total is now ${formatPrice(body.totalCents, currency)}. Nothing was saved — check it and tap again.`
            : (body.error ?? 'Could not place the order')
        )
        if (response.status === 409) loadMenu()
      }
    } catch {
      if (!savedLocally) {
        // Neither the live request nor the local save worked: this order is NOT safe anywhere.
        // Never claim otherwise — show a hard error and leave the cart exactly as it was, so
        // staff know to retry rather than walk away believing it will send itself (point 7).
        setError('Could not save this order on this device. Check the connection and try again — nothing was sent.')
        return
      }
      if (localTicket) onLocalTicketReady?.(localTicket)
      // Safely queued under this key: start the next order fresh, with a new key, so the next
      // offline order is a separate order instead of overwriting this one (B12).
      setCart({})
      setStaffDiscount(false)
      setIdempotencyKey(crypto.randomUUID())
      // The request never reached the server, but it IS safely on this device: Part B3's sync
      // engine sends it automatically once the connection returns — it is not lost. If this
      // was a counter order, it already printed above regardless (B8), and sync will silently
      // claim the print job once it does sync, so it is never printed a second time.
      setError(
        requestedCode
          ? 'No connection. Printed on this laptop; it will send automatically.'
          : 'No connection. The order is saved on this phone and will send automatically.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const categories = Array.from(new Set(items.map((item) => item.category ?? 'Menu')))
  const itemCount = lines.reduce((n, line) => n + line.qty, 0)

  return (
    <div>
      {loadError && <p role="status" className="mb-3 rounded-xl bg-amber-100 p-3 text-base text-amber-950 dark:bg-amber-950 dark:text-amber-100">{loadError}</p>}
      {items.length === 0 && !loadError && <p className="py-6 text-center text-base text-ink-soft">Loading the menu…</p>}
      {categories.map((category) => (
        <section key={category} className="mb-4">
          {categories.length > 1 && <h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-ink-soft" dir="auto">{category}</h3>}
          <ul className={`grid grid-cols-2 gap-3 ${compact ? '' : 'lg:grid-cols-3'}`}>
            {items
              .filter((item) => (item.category ?? 'Menu') === category)
              .map((item) => {
                const qty = cart[item.id]?.qty ?? 0
                return (
                  <li key={item.id} className={`flex flex-col rounded-2xl border bg-surface ${qty > 0 ? 'border-accent ring-2 ring-accent' : 'border-line'} ${item.available ? '' : 'opacity-50'}`}>
                    <button
                      type="button"
                      disabled={!item.available}
                      onClick={() => change(item.id, 1)}
                      aria-label={item.available ? `Add ${item.name}, ${formatPrice(item.priceCents, currency)}` : `${item.name}, sold out`}
                      className="relative flex min-h-24 w-full flex-col items-start justify-between gap-1 rounded-2xl p-3 text-left"
                    >
                      <span className="block break-words pr-8 text-base font-semibold leading-snug text-ink" dir="auto">{item.name}</span>
                      <span className="text-base text-ink-soft">{item.available ? formatPrice(item.priceCents, currency) : 'Sold out'}</span>
                      {qty > 0 && (
                        <span aria-hidden="true" className="absolute right-2 top-2 flex h-8 min-w-8 items-center justify-center rounded-full bg-accent px-2 text-base font-bold text-accent-fg">
                          {qty}
                        </span>
                      )}
                    </button>
                    {qty > 0 && (
                      <div className="flex items-center justify-between gap-1 border-t border-line px-2 py-1">
                        <button type="button" onClick={() => change(item.id, -1)} className="h-12 w-12 rounded-full text-2xl font-semibold text-ink" aria-label={`One less ${item.name}`}>
                          −
                        </button>
                        <span className="text-lg font-bold text-ink">{cart[item.id].qty}</span>
                        <button type="button" onClick={() => change(item.id, 1)} className="h-12 w-12 rounded-full text-2xl font-semibold text-ink" aria-label={`One more ${item.name}`}>
                          +
                        </button>
                      </div>
                    )}
                    {qty > 0 && canGift && (
                      <div className="flex items-center justify-between gap-1 border-t border-line px-2 py-1 text-sm">
                        <button type="button" onClick={() => changeGift(item.id, -1)} className="h-12 w-12 rounded-full text-xl text-ink" aria-label={`One less gift ${item.name}`}>
                          −
                        </button>
                        <span className={`text-center font-semibold ${cart[item.id].giftQty > 0 ? 'text-accent-strong' : 'text-ink-soft'}`}>
                          {cart[item.id].giftQty} gift
                        </span>
                        <button type="button" onClick={() => changeGift(item.id, 1)} className="h-12 w-12 rounded-full text-xl text-ink" aria-label={`One more gift ${item.name}`}>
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

      {removedNotice && (
        <p role="status" className="mb-3 rounded-xl bg-amber-100 p-3 text-base text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          {removedNotice}{' '}
          <button type="button" onClick={() => setRemovedNotice(null)} className="font-semibold underline">OK</button>
        </p>
      )}

      <label className="mb-3 flex min-h-12 items-center gap-3 rounded-xl border border-line bg-surface px-3 text-base text-ink">
        <input type="checkbox" checked={staffDiscount} onChange={(e) => setStaffDiscount(e.target.checked)} />
        Staff discount{staffDiscountPct ? ` (${staffDiscountPct}%)` : ''}
      </label>

      {immediatePay && lines.length > 0 && <ChangeCalculator totalCents={totals.totalCents} currency={currency} />}

      {/* F4: the total and one large button stay in reach while the menu scrolls. */}
      <div className="sticky z-20 -mx-4 mt-2 border-t border-line bg-page/95 px-4 pb-3 pt-2 backdrop-blur" style={{ bottom: 'var(--sticky-bottom, 0px)' }}>
        {(totals.giftCents > 0 || totals.discountCents > 0) && (
          <dl className="mb-2 grid grid-cols-2 gap-x-2 text-sm text-ink-soft">
            <dt>Subtotal</dt><dd className="text-right">{formatPrice(totals.subtotalCents, currency)}</dd>
            {totals.giftCents > 0 && (<><dt>Gifts</dt><dd className="text-right">−{formatPrice(totals.giftCents, currency)}</dd></>)}
            {totals.discountCents > 0 && (<><dt>Discount ({staffDiscountPct}%)</dt><dd className="text-right">−{formatPrice(totals.discountCents, currency)}</dd></>)}
          </dl>
        )}
        {error && <p role="alert" className="mb-2 text-base font-semibold text-red-700 dark:text-red-400">{error}</p>}
        <div className="flex items-center gap-3">
          <p className="shrink-0 text-ink" aria-live="polite">
            <span className="block text-sm text-ink-soft">{itemCount} {itemCount === 1 ? 'item' : 'items'}</span>
            <span className="block text-2xl font-bold" data-testid="pad-total">{formatPrice(totals.totalCents, currency)}</span>
          </p>
          <button
            type="button"
            onClick={placeOrder}
            disabled={lines.length === 0 || submitting}
            className="min-h-14 flex-1 rounded-2xl bg-emerald-700 px-4 text-lg font-bold text-white disabled:opacity-40"
          >
            {submitting
              ? 'Saving…'
              : lines.length === 0
                ? 'Tap drinks to add them'
                : `${immediatePay ? 'Cash taken' : 'Send order'} · ${formatPrice(totals.totalCents, currency)}`}
          </button>
        </div>
      </div>
    </div>
  )
}
