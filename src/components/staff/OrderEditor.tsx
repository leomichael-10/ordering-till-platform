'use client'

import { useEffect, useState } from 'react'
import { computeTotals } from '../../lib/totals'
import { formatPrice, type StaffOrder } from './format'
import { draftToPatchLines } from '../../lib/giftSplit'

type MenuItem = { id: string; name: string; priceCents: number; available: boolean }
// C7: `giftQty` of the `qty` cups are gifts; saving splits a line into paid and gift parts.
type DraftLine = { key: string; lineId?: string; menuItemId?: string; name: string; unitPriceCents: number; qty: number; giftQty: number }

/** Edits an unpaid order's lines, gifts, discount and note, then saves it with PATCH (C5). */
export function OrderEditor({
  order,
  slug,
  currency,
  onSaved,
  onCancel,
}: {
  order: StaffOrder
  slug: string
  currency: string
  onSaved: (order: StaffOrder, message?: string) => void
  onCancel: () => void
}) {
  const fromOrder = (o: StaffOrder): DraftLine[] =>
    o.lines.map((line) => ({ key: line.id, lineId: line.id, name: line.nameSnapshot, unitPriceCents: line.unitPriceCents, qty: line.qty, giftQty: line.isGift ? line.qty : 0 }))
  const [lines, setLines] = useState<DraftLine[]>(() => fromOrder(order))
  const [staffDiscount, setStaffDiscount] = useState(order.staffDiscount)
  const [note, setNote] = useState(order.note ?? '')
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [pct, setPct] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetch(`/api/b/${slug}/menu`).then((response) => response.json()),
      fetch(`/api/staff/pricing?slug=${encodeURIComponent(slug)}`).then((response) => response.json()),
    ])
      .then(([menuBody, pricingBody]: [{ items: MenuItem[] }, { staffDiscountPct: number }]) => {
        setMenu(menuBody.items.filter((item) => item.available))
        setPct(pricingBody.staffDiscountPct)
      })
      .catch(() => setError('Could not load the menu. Editing needs an internet connection.'))
  }, [slug])

  const totals = computeTotals(
    lines.flatMap((line) => [
      { unitPriceCents: line.unitPriceCents, qty: line.qty - line.giftQty, isGift: false },
      { unitPriceCents: line.unitPriceCents, qty: line.giftQty, isGift: true },
    ]),
    staffDiscount,
    staffDiscount ? pct : 0
  )

  function change(key: string, patch: Partial<DraftLine>) {
    setLines((current) =>
      current
        .map((line) => {
          if (line.key !== key) return line
          const next = { ...line, ...patch }
          return { ...next, qty: Math.min(99, next.qty), giftQty: Math.max(0, Math.min(next.giftQty, next.qty)) }
        })
        .filter((line) => line.qty > 0)
    )
  }

  function add(item: MenuItem) {
    setLines((current) => {
      const fresh = current.find((line) => line.menuItemId === item.id && !line.lineId)
      if (fresh) return current.map((line) => (line === fresh ? { ...line, qty: Math.min(99, line.qty + 1) } : line))
      return [...current, { key: crypto.randomUUID(), menuItemId: item.id, name: item.name, unitPriceCents: item.priceCents, qty: 1, giftQty: 0 }]
    })
  }

  async function save() {
    if (lines.length === 0) {
      setError('An order needs at least one drink. Void it instead.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const response = await fetch(`/api/till/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          version: order.version,
          staffDiscount,
          note: note.trim() || null,
          lines: draftToPatchLines(lines),
        }),
      })
      const body = await response.json()
      if (response.ok) onSaved(body as StaffOrder, 'Saved.')
      else if (response.status === 409 && body.order) onSaved(body.order as StaffOrder, 'This order changed on another screen. Nothing was saved — here is the latest.')
      else setError(body.error ?? 'Could not save')
    } catch {
      setError('Editing needs an internet connection. Nothing was saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-3 rounded border border-white/15 p-3">
      <p className="mb-2 text-xl font-bold">Edit {order.code}</p>
      <ul className="mb-3 space-y-2">
        {lines.map((line) => (
          <li key={line.key} className="flex flex-wrap items-center gap-2">
            <button type="button" aria-label={`Fewer ${line.name}`} onClick={() => change(line.key, { qty: line.qty - 1 })} className="h-10 w-10 rounded bg-white/10 text-xl">−</button>
            <span className="w-8 text-center text-lg font-semibold">{line.qty}</span>
            <button type="button" aria-label={`More ${line.name}`} onClick={() => change(line.key, { qty: line.qty + 1 })} className="h-10 w-10 rounded bg-white/10 text-xl">+</button>
            <span className="flex-1"><span dir="auto">{line.name}</span> · {formatPrice(line.unitPriceCents, currency)}</span>
            <span className="flex items-center gap-1 text-sm">
              <button type="button" aria-label={`One less gift ${line.name}`} onClick={() => change(line.key, { giftQty: line.giftQty - 1 })} className="h-10 w-10 rounded bg-white/10">−</button>
              <span className={`min-w-14 text-center ${line.giftQty > 0 ? 'font-semibold text-amber-400' : 'text-white/60'}`}>{line.giftQty} gift</span>
              <button type="button" aria-label={`One more gift ${line.name}`} onClick={() => change(line.key, { giftQty: line.giftQty + 1 })} className="h-10 w-10 rounded bg-white/10">+</button>
            </span>
          </li>
        ))}
      </ul>
      {menu.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {menu.map((item) => (
            <button key={item.id} type="button" onClick={() => add(item)} className="rounded bg-white/10 px-3 py-2 text-sm">
              + <span dir="auto">{item.name}</span>
            </button>
          ))}
        </div>
      )}
      <label className="mb-2 flex items-center gap-2">
        <input type="checkbox" checked={staffDiscount} onChange={(e) => setStaffDiscount(e.target.checked)} /> Staff discount ({pct}%)
      </label>
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Note" className="mb-3 w-full rounded bg-white/10 px-3 py-2" />
      <dl className="mb-3 grid grid-cols-2 gap-1 text-sm">
        <dt>Subtotal</dt><dd className="text-right">{formatPrice(totals.subtotalCents, currency)}</dd>
        <dt>Gifts</dt><dd className="text-right">−{formatPrice(totals.giftCents, currency)}</dd>
        <dt>Discount</dt><dd className="text-right">−{formatPrice(totals.discountCents, currency)}</dd>
        <dt className="text-lg font-bold">Total</dt><dd className="text-right text-lg font-bold">{formatPrice(totals.totalCents, currency)}</dd>
      </dl>
      {error && <p role="alert" className="mb-2 text-sm text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={saving} onClick={save} className="rounded bg-emerald-600 px-4 py-3 font-semibold text-white">Save</button>
        <button type="button" disabled={saving} onClick={onCancel} className="rounded bg-white/10 px-4 py-3">Cancel</button>
      </div>
    </div>
  )
}
