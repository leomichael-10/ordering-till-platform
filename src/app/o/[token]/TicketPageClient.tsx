'use client'

import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'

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

export function TicketPageClient({ token }: { token: string }) {
  const [order, setOrder] = useState<TicketOrder | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const statusRef = useRef<OrderStatus | null>(null)

  useEffect(() => {
    let cancelled = false

    async function poll() {
      try {
        const response = await fetch(`/api/orders/${token}`)
        if (!response.ok) return
        const data: TicketOrder = await response.json()
        if (cancelled) return
        statusRef.current = data.status
        setOrder(data)
      } catch {
        // Offline poll: leave the last known data on screen and try again next tick.
      }
    }

    poll()
    const interval = setInterval(() => {
      if (statusRef.current === 'PAID' || statusRef.current === 'CANCELLED') {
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
      const url = `${process.env.NEXT_PUBLIC_BASE_URL}/o/${token}`
      QRCode.toCanvas(canvasRef.current, url, { width: 240 })
    }
  }, [token])

  useEffect(() => {
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').catch(() => {})
    }
  }, [])

  async function handleCancel() {
    setCancelling(true)
    try {
      const response = await fetch(`/api/orders/${token}/cancel`, { method: 'POST' })
      const body = await response.json()
      statusRef.current = body.status
      setOrder(body)
    } finally {
      setCancelling(false)
    }
  }

  if (!order) {
    return <p className="p-6 text-sm text-black/60 dark:text-white/60">Loading…</p>
  }

  return (
    <div className="mx-auto max-w-sm p-6">
      <h1 className="mb-4 text-xl font-semibold">{order.businessName}</h1>

      <div className="mb-4 rounded bg-white p-4 text-center">
        <canvas ref={canvasRef} width={240} height={240} />
        <p className="mt-2 text-2xl font-bold text-black">{order.code}</p>
      </div>

      <p className="mb-4 rounded bg-black/5 p-3 text-center font-medium dark:bg-white/10">{STATUS_COPY[order.status]}</p>

      <ul className="mb-4 space-y-1">
        {order.lines.map((line, i) => (
          <li key={i} className="flex justify-between text-sm">
            <span>
              {line.qty}× {line.nameSnapshot}
              {line.isGift && ' (gift)'}
            </span>
            <span>{formatPrice(line.unitPriceCents * line.qty, order.currency)}</span>
          </li>
        ))}
      </ul>

      <p className="mb-6 flex justify-between text-lg font-semibold">
        <span>Total</span>
        <span>{formatPrice(order.totalCents, order.currency)}</span>
      </p>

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
