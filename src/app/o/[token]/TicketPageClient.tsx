'use client'

import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { ticketPollingDone } from '../../../lib/ticket'

type OrderStatus = 'PLACED' | 'CLAIMED' | 'PAID' | 'CANCELLED'

type TicketOrder = {
  token: string
  code: string
  status: OrderStatus
  businessName: string
  currency: string
  lines: { nameSnapshot: string; unitPriceCents: number; qty: number; isGift: boolean }[]
  subtotalCents: number
  giftCents: number
  discountCents: number
  totalCents: number
  collectedAt?: string | null
}

const STATUS_COPY: Record<OrderStatus, string> = {
  PLACED: 'Show this at the counter',
  CLAIMED: 'Cashier has your order',
  PAID: 'Paid — collect your drinks',
  CANCELLED: 'Order cancelled',
}

function formatPrice(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`
}

function isTicketOrder(body: unknown): body is TicketOrder {
  return (
    typeof body === 'object' && body !== null &&
    typeof (body as { status?: unknown }).status === 'string' &&
    Array.isArray((body as { lines?: unknown }).lines)
  )
}

export function TicketPageClient({ token, initialOrder }: { token: string; initialOrder: TicketOrder }) {
  const [order, setOrder] = useState<TicketOrder>(initialOrder)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // E1: keep checking after Paid, until the drinks are handed over or the order is cancelled.
  const doneRef = useRef(ticketPollingDone(initialOrder))

  useEffect(() => {
    if (doneRef.current) return
    let cancelled = false

    async function poll() {
      try {
        const response = await fetch(`/api/orders/${token}`)
        if (!response.ok) return
        const data: TicketOrder = await response.json()
        if (cancelled) return
        doneRef.current = ticketPollingDone(data)
        setOrder(data)
      } catch {
        // Offline poll: leave the last known data on screen and try again next tick.
      }
    }

    const interval = setInterval(() => {
      if (doneRef.current) {
        clearInterval(interval)
        return
      }
      poll()
    }, 5000)

    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [token])

  useEffect(() => {
    if (canvasRef.current) {
      // Falls back to the page's own origin so the QR is never "undefined/o/..." if the
      // base-URL env var is unset or wrong in a given deployment.
      const url = `${process.env.NEXT_PUBLIC_BASE_URL || window.location.origin}/o/${token}`
      QRCode.toCanvas(canvasRef.current, url, { width: 240, errorCorrectionLevel: 'M' }).catch(() => {})
    }
  }, [token])

  useEffect(() => {
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').catch(() => {})
    }
  }, [])

  async function handleCancel() {
    setCancelling(true)
    setCancelError(null)
    try {
      const response = await fetch(`/api/orders/${token}/cancel`, { method: 'POST' })
      const body = await response.json()
      if (isTicketOrder(body)) {
        doneRef.current = ticketPollingDone(body)
        setOrder(body)
      } else {
        setCancelError('Could not cancel the order. Please try again.')
      }
    } catch {
      setCancelError('Could not cancel the order. Please try again.')
    } finally {
      setCancelling(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm p-6">
      <h1 className="mb-4 text-xl font-semibold">{order.businessName}</h1>

      <div className="mb-4 rounded bg-white p-4 text-center">
        <canvas ref={canvasRef} width={240} height={240} className="mx-auto" />
        <p className="mt-3 text-sm font-medium text-black/70">Show this to the cashier</p>
        {/* As large as the QR: the cashier can type it if the camera cannot read the screen. */}
        <p className="mx-auto w-[240px] break-all font-mono text-[3.25rem] font-black leading-tight tracking-wider text-black">{order.code}</p>
      </div>

      <p className="mb-4 rounded bg-black/5 p-3 text-center font-medium dark:bg-white/10">{order.collectedAt ? 'Collected — enjoy!' : STATUS_COPY[order.status]}</p>

      <ul className="mb-2 space-y-1">
        {order.lines.map((line, i) => (
          <li key={i} className="flex justify-between text-sm">
            <span>
              {line.qty}× {line.nameSnapshot}
              {line.isGift && ' (gift)'}
            </span>
            <span>{line.isGift ? formatPrice(0, order.currency) : formatPrice(line.unitPriceCents * line.qty, order.currency)}</span>
          </li>
        ))}
      </ul>

      <div className="mb-6 space-y-1 text-sm">
        <p className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatPrice(order.subtotalCents, order.currency)}</span>
        </p>
        {order.giftCents > 0 && (
          <p className="flex justify-between text-black/60 dark:text-white/60">
            <span>Gifts</span>
            <span>−{formatPrice(order.giftCents, order.currency)}</span>
          </p>
        )}
        {order.discountCents > 0 && (
          <p className="flex justify-between text-black/60 dark:text-white/60">
            <span>Staff discount</span>
            <span>−{formatPrice(order.discountCents, order.currency)}</span>
          </p>
        )}
        <p className="flex justify-between text-lg font-semibold">
          <span>Total</span>
          <span>{formatPrice(order.totalCents, order.currency)}</span>
        </p>
      </div>

      {cancelError && <p className="mb-4 text-sm text-red-700 dark:text-red-400">{cancelError}</p>}

      <button
        onClick={handleCancel}
        disabled={order.status !== 'PLACED' || cancelling}
        className="w-full text-center text-sm text-red-700 underline disabled:text-black/30 disabled:no-underline dark:text-red-400 dark:disabled:text-white/30"
      >
        Cancel order
      </button>
    </div>
  )
}
