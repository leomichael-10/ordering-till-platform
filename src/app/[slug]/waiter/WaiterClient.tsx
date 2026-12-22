'use client'

import { useCallback, useEffect, useState } from 'react'
import { OrderPad } from '../../../components/staff/OrderPad'
import { SignOutButton } from '../../../components/staff/SignOutButton'
import { TicketQr } from '../../../components/staff/TicketQr'
import { formatPrice, type StaffOrder } from '../../../components/staff/format'

type Progress = { day: string; ordersTaken: number; salesCents: number }

/**
 * The waiter's phone: take the order and the cash at the table, then show the QR for the
 * customer to photograph. The customer shows that photo at the counter to collect.
 */
export function WaiterClient({
  slug,
  displayName,
  businessName,
  currency,
  canGift = false,
}: {
  slug: string
  displayName: string
  businessName: string
  currency: string
  /** An owner taking a table order can still gift a line; a waiter never can. */
  canGift?: boolean
}) {
  const [placed, setPlaced] = useState<StaffOrder | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)

  const loadProgress = useCallback(async () => {
    try {
      const response = await fetch(`/api/staff/me/today?slug=${encodeURIComponent(slug)}`)
      if (response.ok) setProgress(await response.json())
    } catch {
      // Keep the last figures on screen when the connection drops.
    }
  }, [slug])

  useEffect(() => {
    loadProgress()
  }, [loadProgress])

  return (
    <div className="mx-auto min-h-screen max-w-md bg-neutral-950 p-4 text-neutral-100">
      <header className="mb-4 flex items-start justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <p className="text-sm text-white/60">{businessName}</p>
          <h1 className="text-lg font-semibold">{displayName}</h1>
          {progress && (
            <p className="mt-1 text-sm text-white/70">
              Today: {progress.ordersTaken} {progress.ordersTaken === 1 ? 'order' : 'orders'} · {formatPrice(progress.salesCents, currency)}
            </p>
          )}
        </div>
        <SignOutButton slug={slug} className="rounded px-3 py-2 text-sm text-white/60 underline" />
      </header>

      {placed ? (
        <div>
          <p className="mb-3 text-center text-lg font-semibold">Ask the customer to take a photo of this code</p>
          <TicketQr token={placed.token} code={placed.code} />
          <ul className="mt-4 space-y-1 text-sm">
            {placed.lines.map((line, i) => (
              <li key={i} className="flex justify-between">
                <span>{line.qty}× {line.nameSnapshot}</span>
                <span>{formatPrice(line.unitPriceCents * line.qty, currency)}</span>
              </li>
            ))}
          </ul>
          {placed.giftCents > 0 && (
            <p className="mt-1 flex justify-between text-sm text-amber-400">
              <span>Gift</span>
              <span>−{formatPrice(placed.giftCents, currency)}</span>
            </p>
          )}
          {placed.discountCents > 0 && (
            <p className="mt-1 flex justify-between text-sm text-white/60">
              <span>Staff discount</span>
              <span>−{formatPrice(placed.discountCents, currency)}</span>
            </p>
          )}
          <p className="mt-2 flex justify-between text-xl font-semibold">
            <span>Cash taken</span>
            <span>{formatPrice(placed.totalCents, currency)}</span>
          </p>
          <button
            type="button"
            onClick={() => setPlaced(null)}
            className="mt-6 w-full rounded bg-white px-4 py-4 text-lg font-semibold text-black"
          >
            New order
          </button>
        </div>
      ) : (
        <OrderPad
          slug={slug}
          currency={currency}
          canGift={canGift}
          onPlaced={(order) => {
            setPlaced(order)
            loadProgress()
          }}
        />
      )}
    </div>
  )
}
