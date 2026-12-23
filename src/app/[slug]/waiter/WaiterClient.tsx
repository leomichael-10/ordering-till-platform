'use client'

import { useCallback, useEffect, useState } from 'react'
import { OfflineStatus } from '../../../components/staff/OfflineStatus'
import { FailedOrdersPanel } from '../../../components/staff/FailedOrdersPanel'
import { OrderPad } from '../../../components/staff/OrderPad'
import { SignOutButton } from '../../../components/staff/SignOutButton'
import { formatCairoTime, formatPrice, type StaffOrder } from '../../../components/staff/format'
import { loadSnapshot, saveSnapshot } from '../../../lib/offline/snapshot'
import { markQueuedOrderPickedUp } from '../../../lib/offline/queue'
import { saveQueuedCollect } from '../../../lib/offline/collectQueue'
import { useOfflineSync } from '../../../lib/offline/useOfflineSync'
import { SessionExpiryGuard } from '../../../components/staff/SessionExpiryGuard'

type Progress = { day: string; ordersTaken: number; salesCents: number; owedOrders: number; owedCents: number }
type Tab = 'new' | 'mine'

/**
 * The waiter's phone: take the order at the table and send it on, unpaid, to the counter —
 * then check "My orders" to see whether the cashier has picked it up and taken the cash.
 * No QR here: the waiter never shows the customer anything, and never scans anything either.
 */
export function WaiterClient({
  slug,
  userId,
  displayName,
  businessName,
  currency,
  canGift = false,
  immediatePay = false,
}: {
  slug: string
  /** Whoever is signed in right now, recorded on every order this device takes so a sync
   *  retried after a sign-out/sign-in never sends it under a different person's name (B9). */
  userId: string
  displayName: string
  businessName: string
  currency: string
  /** An owner taking a table order can still gift a line; a waiter never can. */
  canGift?: boolean
  /** An owner ringing up a table order is paid on the spot, same as a counter order. */
  immediatePay?: boolean
}) {
  const [tab, setTab] = useState<Tab>('new')
  const [confirmed, setConfirmed] = useState<StaffOrder | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [orders, setOrders] = useState<StaffOrder[] | null>(null)
  const [ordersError, setOrdersError] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [pickedUpError, setPickedUpError] = useState<string | null>(null)
  const offlineSync = useOfflineSync()
  const { pendingCollects, refresh } = offlineSync
  // The device's queue isn't scoped to a business — only show this business's own unsent orders.
  const pending = offlineSync.pending.filter((o) => o.slug === slug)

  const loadProgress = useCallback(async () => {
    try {
      const response = await fetch(`/api/staff/me/today?slug=${encodeURIComponent(slug)}`)
      if (response.ok) setProgress(await response.json())
    } catch {
      // Keep the last figures on screen when the connection drops.
    }
  }, [slug])

  const loadOrders = useCallback(async () => {
    const snapshotKey = `my-orders:${slug}`
    try {
      const response = await fetch(`/api/staff/me/orders?slug=${encodeURIComponent(slug)}`)
      if (!response.ok) throw new Error()
      const body = (await response.json()) as { orders: StaffOrder[] }
      setOrders(body.orders)
      setOrdersError(null)
      await saveSnapshot(snapshotKey, body.orders)
    } catch {
      const snapshot = await loadSnapshot<StaffOrder[]>(snapshotKey)
      if (snapshot) {
        setOrders(snapshot.data)
        setOrdersError(`Offline — showing orders saved at ${new Date(snapshot.savedAt).toLocaleTimeString()}.`)
      } else {
        setOrdersError('Could not load your orders. Check the connection.')
      }
    }
  }, [slug])

  useEffect(() => {
    loadProgress()
  }, [loadProgress])

  // Polls only while "My orders" is open, so a cashier's pay/hand-over shows up quickly.
  useEffect(() => {
    if (tab !== 'mine') return
    loadOrders()
    const interval = setInterval(loadOrders, 5000)
    return () => clearInterval(interval)
  }, [tab, loadOrders])

  async function cancelOrder(order: StaffOrder) {
    if (cancellingId) return
    setCancellingId(order.id)
    setCancelError(null)
    try {
      const response = await fetch(`/api/staff/orders/${order.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, version: order.version }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        setCancelError(body?.error ?? 'Could not cancel the order')
      }
      await loadOrders()
    } catch {
      setCancelError('No connection. Try again.')
    } finally {
      setCancellingId(null)
    }
  }

  // The order hasn't even reached the server yet: nothing to send until it does. Sync queues
  // the matching collect action itself, right after this order's own send succeeds (B6).
  async function markQueuedPickedUp(idempotencyKey: string) {
    await markQueuedOrderPickedUp(idempotencyKey)
    refresh()
  }

  // The order already synced: queue the pickup like any other staff action — saved offline
  // first, sent (or retried) by the same sync loop (B6).
  async function markOrderPickedUp(order: StaffOrder) {
    const savedLocally = await saveQueuedCollect({
      orderId: order.id, slug, version: order.version, queuedAt: new Date().toISOString(), tappedByUserId: userId,
    })
    if (!savedLocally) {
      // Never claim this pickup is saved when it is not (B8 review point 7): no IndexedDB, or
      // the write itself failed.
      setPickedUpError('Could not save this on this device. Check the connection and try again.')
      return
    }
    refresh()
  }

  return (
    <div className="mx-auto min-h-screen max-w-md bg-neutral-950 p-4 text-neutral-100">
      <SessionExpiryGuard slug={slug} />
      <header className="mb-4 flex items-start justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <p className="text-sm text-white/60" dir="auto">{businessName}</p>
          <h1 className="text-lg font-semibold" dir="auto">{displayName}</h1>
          {progress && (
            <p className="mt-1 text-sm text-white/70">
              Today: {progress.ordersTaken} {progress.ordersTaken === 1 ? 'order' : 'orders'} · {formatPrice(progress.salesCents, currency)}
              {progress.owedOrders > 0 && <> · Owed {formatPrice(progress.owedCents, currency)}</>}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-1">
          <OfflineStatus status={offlineSync} />
          <SignOutButton slug={slug} className="rounded px-3 py-2 text-sm text-white/60 underline" />
        </div>
      </header>

      <FailedOrdersPanel
        orders={pending.filter((order) => order.lastError)}
        collects={pendingCollects.filter((c) => c.lastError)}
        tillActions={offlineSync.pendingTillActions.filter((a) => a.lastError)}
        currency={currency}
        onRetry={refresh}
      />

      <div className="mb-4 flex gap-1 rounded bg-white/5 p-1">
        <button
          type="button"
          onClick={() => setTab('new')}
          className={`flex-1 rounded px-3 py-2 text-sm font-semibold ${tab === 'new' ? 'bg-white text-black' : 'text-white/70'}`}
        >
          New order
        </button>
        <button
          type="button"
          onClick={() => setTab('mine')}
          className={`flex-1 rounded px-3 py-2 text-sm font-semibold ${tab === 'mine' ? 'bg-white text-black' : 'text-white/70'}`}
        >
          My orders
        </button>
      </div>

      {tab === 'new' ? (
        confirmed ? (
          <div>
            <p className="mb-3 text-center text-lg font-semibold">
              {confirmed.code} · {confirmed.lines.reduce((n, l) => n + l.qty, 0)} items
            </p>
            <ul className="space-y-1 text-sm">
              {confirmed.lines.map((line, i) => (
                <li key={i} className="flex justify-between">
                  <span>{line.qty}× <span dir="auto">{line.nameSnapshot}</span></span>
                  <span>{formatPrice(line.unitPriceCents * line.qty, currency)}</span>
                </li>
              ))}
            </ul>
            {confirmed.giftCents > 0 && (
              <p className="mt-1 flex justify-between text-sm text-amber-400">
                <span>Gift</span>
                <span>−{formatPrice(confirmed.giftCents, currency)}</span>
              </p>
            )}
            {confirmed.discountCents > 0 && (
              <p className="mt-1 flex justify-between text-sm text-white/60">
                <span>Staff discount</span>
                <span>−{formatPrice(confirmed.discountCents, currency)}</span>
              </p>
            )}
            <p className="mt-2 flex justify-between text-xl font-semibold">
              <span>{immediatePay ? 'Cash taken' : 'Total owed'}</span>
              <span>{formatPrice(confirmed.totalCents, currency)}</span>
            </p>
            {!immediatePay && <p className="mt-2 text-sm text-white/60">Sent to the counter. Settle up with the cashier later.</p>}
            <button
              type="button"
              onClick={() => setConfirmed(null)}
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
            immediatePay={immediatePay}
            takenByUserId={userId}
            onPlaced={(order) => {
              setConfirmed(order)
              loadProgress()
              setOrders(null)
            }}
          />
        )
      ) : (
        <div>
          {ordersError && <p className="mb-3 rounded bg-red-950 p-2 text-sm text-red-200">{ordersError}</p>}
          {cancelError && <p role="alert" className="mb-3 text-sm text-red-400">{cancelError}</p>}
          {pickedUpError && <p role="alert" className="mb-3 text-sm text-red-400">{pickedUpError}</p>}

          {pending.length > 0 && (
            <ul className="mb-4 space-y-3">
              {pending.map((queued) => (
                <li key={queued.idempotencyKey} className="rounded border-2 border-amber-500 bg-amber-950/40 p-4">
                  <p className="mb-3 text-center text-base font-bold text-amber-200">
                    Not sent yet. Show this to the counter.
                  </p>
                  <ul className="space-y-2">
                    {queued.lines.map((line, i) => (
                      <li key={i} className="flex justify-between text-2xl font-bold text-white">
                        <span>{line.qty}× {line.nameSnapshot || 'Item'}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={queued.pickedUpOffline === true}
                    onClick={() => markQueuedPickedUp(queued.idempotencyKey)}
                    className="mt-4 w-full rounded bg-white px-4 py-3 text-base font-semibold text-black disabled:opacity-60"
                  >
                    {queued.pickedUpOffline ? 'Picked up ✓ — will sync once sent' : 'Mark picked up'}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {orders === null ? (
            <p className="text-sm text-white/60">Loading…</p>
          ) : orders.length === 0 && pending.length === 0 ? (
            <p className="text-sm text-white/60">No orders yet today.</p>
          ) : (
            <ul className="space-y-2">
              {orders.map((order) => {
                const collectSending = pendingCollects.some((c) => c.orderId === order.id)
                return (
                  <li key={order.id} className="rounded border border-white/15 p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{order.code}</span>
                      <span className="text-sm text-white/60">{formatCairoTime(order.placedAt)}</span>
                    </div>
                    <p className="mt-1 text-sm text-white/70">
                      {order.lines.reduce((n, l) => n + l.qty, 0)} items · {formatPrice(order.totalCents, currency)}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className={statusClassName(order)}>{statusLabel(order)}</span>
                      <div className="flex gap-2">
                        {order.status === 'PLACED' && !order.collectedAt && (
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={() => cancelOrder(order)}
                            className="rounded bg-red-900/60 px-3 py-1 text-xs font-semibold text-red-100 disabled:opacity-40"
                          >
                            {cancellingId === order.id ? 'Cancelling…' : 'Cancel'}
                          </button>
                        )}
                        {order.status === 'PLACED' && !order.collectedAt && (
                          <button
                            type="button"
                            disabled={collectSending}
                            onClick={() => markOrderPickedUp(order)}
                            className="rounded bg-white/15 px-3 py-1 text-xs font-semibold text-white disabled:opacity-60"
                          >
                            {collectSending ? 'Picked up…' : 'Mark picked up'}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function statusLabel(order: StaffOrder): string {
  if (order.status === 'CANCELLED') return 'Cancelled'
  if (order.status === 'PAID') return order.collectedAt ? 'Paid · picked up' : 'Paid · awaiting pickup'
  return order.collectedAt ? 'Picked up · owed' : 'Sent · owed'
}

function statusClassName(order: StaffOrder): string {
  const base = 'rounded px-2 py-1 text-xs font-semibold'
  if (order.status === 'CANCELLED') return `${base} bg-white/10 text-white/50`
  if (order.status === 'PAID') return `${base} bg-emerald-900/50 text-emerald-200`
  return `${base} bg-amber-900/50 text-amber-200`
}
