'use client'

import { useState } from 'react'
import type { QueuedStaffOrder } from '../../lib/offline/queue'
import { formatFailedOrderDetails } from '../../lib/offline/failedOrderText'

/**
 * The server definitely rejected one of these queued orders (spec B10): never dropped
 * silently, shown with its reason, and staff can retry the whole queue or copy the details
 * to hand to someone else.
 */
export function FailedOrdersPanel({
  orders,
  currency,
  onRetry,
}: {
  orders: QueuedStaffOrder[]
  currency: string
  onRetry: () => void
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  if (orders.length === 0) return null

  async function copy(order: QueuedStaffOrder) {
    const text = formatFailedOrderDetails(order, currency)
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(order.idempotencyKey)
      setTimeout(() => setCopiedKey((key) => (key === order.idempotencyKey ? null : key)), 2000)
    } catch {
      window.prompt('Copy this order:', text)
    }
  }

  return (
    <div className="mb-4 space-y-2 rounded border border-red-500/40 bg-red-500/10 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-red-200">
          {orders.length} {orders.length === 1 ? 'order was' : 'orders were'} refused — not sent, saved on this device
        </p>
        <button type="button" onClick={onRetry} className="rounded bg-red-500/30 px-2 py-1 text-xs font-semibold text-red-100">
          Retry now
        </button>
      </div>
      <ul className="space-y-2">
        {orders.map((order) => (
          <li key={order.idempotencyKey} className="rounded bg-black/20 p-2 text-sm">
            <p className="text-white/80">{order.lines.map((line) => `${line.qty}x ${line.nameSnapshot ?? line.menuItemId}`).join(', ')}</p>
            <p className="text-red-300">{order.lastError ?? 'Unknown error'}</p>
            <button
              type="button"
              onClick={() => copy(order)}
              className="mt-1 rounded bg-white/10 px-2 py-1 text-xs text-white/80"
            >
              {copiedKey === order.idempotencyKey ? 'Copied' : 'Copy details'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
