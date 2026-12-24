'use client'

import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { ticketPollingDone, ticketSteps, ticketUrl } from '../../../lib/ticket'
import { accentVars } from '../../../lib/accent'
import { formatPrice } from '../../../lib/price'
import { TicketGift } from '../../../components/gifts/TicketGift'

type OrderStatus = 'PLACED' | 'CLAIMED' | 'PAID' | 'CANCELLED'

type TicketOrder = {
  token: string
  code: string
  status: OrderStatus
  businessName: string
  currency: string
  accentColor?: string | null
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
      QRCode.toCanvas(canvasRef.current, ticketUrl(token), { width: 240, errorCorrectionLevel: 'M' }).catch(() => {})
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

  const steps = ticketSteps(order)
  const statusLine = order.collectedAt ? 'Collected — enjoy!' : STATUS_COPY[order.status]

  return (
    <div className="brand min-h-dvh" style={accentVars(order.accentColor) as React.CSSProperties}>
      <header className="bg-accent px-4 pb-5 pt-[max(1.25rem,env(safe-area-inset-top))] text-accent-fg">
        <div className="mx-auto max-w-sm">
          <p className="text-sm font-semibold uppercase tracking-wide opacity-90">Your order</p>
          <h1 className="text-2xl font-bold leading-tight" dir="auto">{order.businessName}</h1>
        </div>
      </header>

      <main className="mx-auto max-w-sm p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {steps.length > 0 ? (
          <ol aria-label="Order progress" className="mb-4 grid grid-cols-3 gap-2">
            {steps.map((step) => (
              <li
                key={step.label}
                aria-current={step.state === 'current' ? 'step' : undefined}
                className={`rounded-xl px-2 py-3 text-center text-base font-semibold ${
                  step.state === 'done'
                    ? 'bg-accent text-accent-fg'
                    : step.state === 'current'
                      ? 'border-2 border-accent bg-surface text-accent-strong'
                      : 'border border-line bg-surface text-ink-soft'
                }`}
              >
                <span aria-hidden="true">{step.state === 'done' ? '✓ ' : ''}</span>
                {step.label}
                <span className="sr-only">{step.state === 'done' ? ' (done)' : step.state === 'current' ? ' (next)' : ''}</span>
              </li>
            ))}
          </ol>
        ) : null}

        <p role="status" className={`mb-4 rounded-xl p-3 text-center text-lg font-semibold ${order.status === 'CANCELLED' ? 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-100' : 'bg-muted text-ink'}`}>
          {statusLine}
        </p>

        <TicketGift token={token} status={order.status} collected={Boolean(order.collectedAt)} />
        <div className="mb-4 rounded-2xl bg-white p-4 text-center shadow-sm">
          <canvas ref={canvasRef} width={240} height={240} className="mx-auto" />
          <p className="mt-3 text-sm font-semibold text-black/70">Show this to the cashier</p>
          {/* As large as the QR: the cashier can type it if the camera cannot read the screen. */}
          <p className="mx-auto w-[240px] break-all font-mono text-[3.25rem] font-black leading-tight tracking-wider text-black">{order.code}</p>
        </div>

        <section aria-label="What you ordered" className="mb-4 rounded-2xl border border-line bg-surface p-4">
          <ul className="mb-3 space-y-2">
            {order.lines.map((line, i) => (
              <li key={i} className="flex justify-between gap-3 text-base">
                <span className="min-w-0 break-words">
                  {line.qty}× <span dir="auto">{line.nameSnapshot}</span>
                  {line.isGift && ' (gift)'}
                </span>
                <span className="shrink-0">{line.isGift ? formatPrice(0, order.currency) : formatPrice(line.unitPriceCents * line.qty, order.currency)}</span>
              </li>
            ))}
          </ul>

          <div className="space-y-1 border-t border-line pt-3 text-base">
            <p className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatPrice(order.subtotalCents, order.currency)}</span>
            </p>
            {order.giftCents > 0 && (
              <p className="flex justify-between text-ink-soft">
                <span>Gifts</span>
                <span>−{formatPrice(order.giftCents, order.currency)}</span>
              </p>
            )}
            {order.discountCents > 0 && (
              <p className="flex justify-between text-ink-soft">
                <span>Staff discount</span>
                <span>−{formatPrice(order.discountCents, order.currency)}</span>
              </p>
            )}
            <p className="flex justify-between text-xl font-bold">
              <span>Total</span>
              <span>{formatPrice(order.totalCents, order.currency)}</span>
            </p>
          </div>
        </section>

        {cancelError && <p role="alert" className="mb-4 text-base text-red-700 dark:text-red-400">{cancelError}</p>}

        {order.status === 'PLACED' && (
          <button
            type="button"
            onClick={handleCancel}
            disabled={cancelling}
            className="min-h-12 w-full rounded-xl border border-red-300 text-base font-semibold text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-400"
          >
            {cancelling ? 'Cancelling…' : 'Cancel order'}
          </button>
        )}
      </main>
    </div>
  )
}
