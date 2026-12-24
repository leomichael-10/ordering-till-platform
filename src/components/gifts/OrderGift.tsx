'use client'

import { useEffect, useState } from 'react'
import { linesWithGift } from '../../lib/gifts'
import type { StaffOrder } from '../staff/format'

export type TillGift = {
  claimId: string
  code: string
  customerName: string
  fromBusiness: string
  fromCode: string
  gift: string
  needs: string | null
  conditionMet: boolean | null
  menuItemId: string | null
  usedAt: string | null
}

/**
 * On an opened order at the till: the gift this customer earned at another business, with one
 * button that marks it as given and puts the free item on the order. Shows nothing otherwise.
 */
export function OrderGift({ slug, order, onChanged }: { slug: string; order: StaffOrder; onChanged: (order: StaffOrder) => void }) {
  const [gift, setGift] = useState<TillGift | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/till/gifts?slug=${encodeURIComponent(slug)}&orderId=${encodeURIComponent(order.id)}`, { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : { gift: null }))
      .then((body: { gift: TillGift | null }) => {
        if (!cancelled) setGift(body.gift)
      })
      .catch(() => {}) // No connection: the order can still be paid.
    return () => {
      cancelled = true
    }
  }, [slug, order.id, order.version])

  async function give(current: TillGift) {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch('/api/till/gifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, claimId: current.claimId, orderId: order.id }),
      })
      if (!response.ok) {
        setMessage(((await response.json()) as { error?: string }).error ?? 'That did not work')
        return
      }
      setGift({ ...current, usedAt: new Date().toISOString() })
      if (!current.menuItemId) return
      const edited = await fetch(`/api/till/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, version: order.version, lines: linesWithGift(order.lines, current.menuItemId) }),
      }).catch(() => null)
      if (edited?.ok) onChanged((await edited.json()) as StaffOrder)
      else setMessage('The gift is marked as given, but it is not on the order. Press Edit and add it as a gift.')
    } catch {
      setMessage('No connection. Nothing was changed. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!gift) return null
  return (
    <section aria-label="Gift" className="my-3 rounded border-2 border-amber-400 bg-amber-400/10 p-3">
      <p className="text-lg font-bold text-amber-200" dir="auto">🎁 {gift.gift}</p>
      <p className="text-sm text-white/80">
        <span dir="auto">{gift.customerName}</span> · from <span dir="auto">{gift.fromBusiness}</span> · {gift.fromCode}
      </p>
      {gift.usedAt ? (
        <p className="mt-2 font-semibold text-emerald-300">تم إعطاء الهدية · Gift given</p>
      ) : order.status !== 'PLACED' ? (
        <p className="mt-2 text-sm text-amber-200">This order is already paid. Use the Gifts page to give it on another order.</p>
      ) : gift.conditionMet === false ? (
        <p className="mt-2 text-sm text-amber-200" dir="rtl">{gift.needs}. الطلب ده مافيهوش الصنف المطلوب.</p>
      ) : (
        <button type="button" disabled={busy} onClick={() => give(gift)} className="mt-2 rounded bg-amber-400 px-4 py-3 font-semibold text-black disabled:opacity-50">
          أضف الهدية · Add gift
        </button>
      )}
      {message && <p role="alert" className="mt-2 text-sm text-amber-200">{message}</p>}
    </section>
  )
}
