'use client'

import { useState } from 'react'
import type { QueuedStaffOrder } from '../../lib/offline/queue'
import type { QueuedCollect } from '../../lib/offline/collectQueue'
import type { QueuedTillAction } from '../../lib/offline/tillActionQueue'
import { formatFailedActionDetails, formatFailedOrderDetails } from '../../lib/offline/failedOrderText'

type FailedItem = { key: string; description: string; error: string; copyText: string }

/**
 * The server definitely rejected one of these queued orders, pickups or payments (spec B10,
 * B8 review point 2): never dropped silently, shown with its reason, and staff can retry the
 * whole queue or copy the details to hand to someone else. Takes every queue's own failed
 * items (already filtered to ones with a lastError) so one panel covers all of them — a
 * cashier's offline payment is just as visible here as a new order that was refused.
 */
export function FailedOrdersPanel({
  orders,
  collects = [],
  tillActions = [],
  currency,
  onRetry,
}: {
  orders: QueuedStaffOrder[]
  collects?: QueuedCollect[]
  tillActions?: QueuedTillAction[]
  currency: string
  onRetry: () => void
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const items: FailedItem[] = [
    ...orders.map((order) => ({
      key: `order-${order.idempotencyKey}`,
      description: order.lines.map((line) => `${line.qty}x ${line.nameSnapshot ?? line.menuItemId}`).join(', '),
      error: order.lastError ?? 'Unknown error',
      copyText: formatFailedOrderDetails(order, currency),
    })),
    ...collects.map((collect) => ({
      key: `collect-${collect.orderId}`,
      description: `Pickup for order ${collect.orderId}`,
      error: collect.lastError ?? 'Unknown error',
      copyText: formatFailedActionDetails('Pickup', collect.orderId, collect.queuedAt, collect.lastError),
    })),
    ...tillActions.map((action) => ({
      key: `till-${action.orderId}-${action.action}`,
      description: `${action.action === 'pay' ? 'Payment' : 'Hand-over'} for order ${action.orderId}`,
      error: action.lastError ?? 'Unknown error',
      copyText: formatFailedActionDetails(action.action === 'pay' ? 'Payment' : 'Hand-over', action.orderId, action.queuedAt, action.lastError),
    })),
  ]

  if (items.length === 0) return null

  async function copy(item: FailedItem) {
    try {
      await navigator.clipboard.writeText(item.copyText)
      setCopiedKey(item.key)
      setTimeout(() => setCopiedKey((key) => (key === item.key ? null : key)), 2000)
    } catch {
      window.prompt('Copy this:', item.copyText)
    }
  }

  return (
    <div className="mb-4 space-y-2 rounded border border-red-500/40 bg-red-500/10 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-red-200">
          {items.length} {items.length === 1 ? 'thing was' : 'things were'} refused — not sent, saved on this device
        </p>
        <button type="button" onClick={onRetry} className="rounded bg-red-500/30 px-2 py-1 text-xs font-semibold text-red-100">
          Retry now
        </button>
      </div>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.key} className="rounded bg-black/20 p-2 text-sm">
            <p className="text-white/80">{item.description}</p>
            <p className="text-red-300">{item.error}</p>
            <button
              type="button"
              onClick={() => copy(item)}
              className="mt-1 rounded bg-white/10 px-2 py-1 text-xs text-white/80"
            >
              {copiedKey === item.key ? 'Copied' : 'Copy details'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
