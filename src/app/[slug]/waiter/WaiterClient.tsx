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
import { Tabs } from '../../../components/ui/Tabs'
import { Badge } from '../../../components/ui/Badge'
import { Skeleton } from '../../../components/ui/Skeleton'
import { EmptyState } from '../../../components/ui/EmptyState'
import type { BadgeTone } from '../../../components/ui/styles'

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

  const owed = pending.length + (orders ?? []).filter((o) => o.status === 'PLACED').length

  return (
    <div
      className="min-h-dvh bg-page text-ink"
      style={{ '--sticky-bottom': 'calc(3.5rem + env(safe-area-inset-bottom))', paddingBottom: 'calc(4rem + env(safe-area-inset-bottom))' } as React.CSSProperties}
    >
      <SessionExpiryGuard slug={slug} />
      <header className="border-b border-line bg-surface px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-2xl items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm text-ink-soft" dir="auto">{businessName}</p>
            <h1 className="text-xl font-bold" dir="auto">{displayName}</h1>
            {progress && (
              <p className="mt-1 text-sm text-ink-soft">
                Today: {progress.ordersTaken} {progress.ordersTaken === 1 ? 'order' : 'orders'} · {formatPrice(progress.salesCents, currency)}
                {progress.owedOrders > 0 && <> · Owed {formatPrice(progress.owedCents, currency)}</>}
              </p>
            )}
          </div>
          <SignOutButton slug={slug} className="min-h-12 shrink-0 rounded-xl px-3 text-base font-semibold text-ink-soft underline" />
        </div>
        <div className="mx-auto mt-2 max-w-2xl">
          <OfflineStatus status={offlineSync} />
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-4">
        <FailedOrdersPanel
          orders={pending.filter((order) => order.lastError)}
          collects={pendingCollects.filter((c) => c.lastError)}
          tillActions={offlineSync.pendingTillActions.filter((a) => a.lastError)}
          currency={currency}
          onRetry={refresh}
        />

        {tab === 'new' ? (
          <>
            {/* F4: no extra tap after sending: the result shows here and the pad is ready again. */}
            {confirmed && (
              <div role="status" className="mb-4 rounded-2xl border border-emerald-300 bg-emerald-50 p-3 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-semibold">
                    {immediatePay ? 'Paid' : 'Sent'} {confirmed.code} · {confirmed.lines.reduce((n, l) => n + l.qty, 0)} items · {immediatePay ? 'Cash taken' : 'Total owed'}{' '}
                    {formatPrice(confirmed.totalCents, currency)}
                  </p>
                  <button type="button" onClick={() => setConfirmed(null)} aria-label="Hide this message" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl">
                    ×
                  </button>
                </div>
                <p className="mt-1 text-sm">
                  {confirmed.lines.map((line, i) => (
                    <span key={i}>
                      {i > 0 ? ', ' : ''}
                      {line.qty}× <span dir="auto">{line.nameSnapshot}</span>
                      {line.isGift ? ' (gift)' : ''}
                    </span>
                  ))}
                  {!immediatePay && ' — settle up with the cashier later.'}
                </p>
              </div>
            )}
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
          </>
        ) : (
          <div>
            {ordersError && <p role="status" className="mb-3 rounded-xl bg-amber-100 p-3 text-base text-amber-950 dark:bg-amber-950 dark:text-amber-100">{ordersError}</p>}
            {cancelError && <p role="alert" className="mb-3 text-base font-semibold text-red-700 dark:text-red-400">{cancelError}</p>}
            {pickedUpError && <p role="alert" className="mb-3 text-base font-semibold text-red-700 dark:text-red-400">{pickedUpError}</p>}

            {pending.length > 0 && (
              <ul className="mb-4 space-y-3">
                {pending.map((queued) => (
                  <li key={queued.idempotencyKey} className="rounded-2xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950 dark:text-amber-50">
                    <p className="mb-3 text-center text-base font-bold">Not sent yet. Show this to the counter.</p>
                    <ul className="space-y-2">
                      {queued.lines.map((line, i) => (
                        <li key={i} className="text-2xl font-bold">
                          {line.qty}× <span dir="auto">{line.nameSnapshot || 'Item'}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      disabled={queued.pickedUpOffline === true}
                      onClick={() => markQueuedPickedUp(queued.idempotencyKey)}
                      className="mt-4 min-h-12 w-full rounded-xl bg-amber-900 px-4 text-base font-semibold text-white disabled:opacity-60"
                    >
                      {queued.pickedUpOffline ? 'Picked up ✓ — will sync once sent' : 'Mark picked up'}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {orders === null ? (
              <Skeleton lines={3} label="Loading your orders" />
            ) : orders.length === 0 && pending.length === 0 ? (
              <EmptyState title="No orders yet today">Orders you send show up here.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {orders.map((order) => {
                  const collectSending = pendingCollects.some((c) => c.orderId === order.id)
                  const open = order.status === 'PLACED' && !order.collectedAt
                  return (
                    <li key={order.id} className="rounded-2xl border border-line bg-surface p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono text-lg font-bold">{order.code}</span>
                        <span className="text-sm text-ink-soft">{formatCairoTime(order.placedAt)}</span>
                      </div>
                      <p className="mt-1 text-base text-ink-soft">
                        {order.lines.reduce((n, l) => n + l.qty, 0)} items · {formatPrice(order.totalCents, currency)}
                      </p>
                      <div className="mt-2">
                        <Badge tone={statusTone(order)}>{statusLabel(order)}</Badge>
                      </div>
                      {open && (
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={collectSending}
                            onClick={() => markOrderPickedUp(order)}
                            className="min-h-12 rounded-xl bg-accent px-3 text-base font-semibold text-accent-fg disabled:opacity-60"
                          >
                            {collectSending ? 'Picked up…' : 'Mark picked up'}
                          </button>
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={() => cancelOrder(order)}
                            className="min-h-12 rounded-xl border border-red-300 px-3 text-base font-semibold text-red-700 disabled:opacity-40 dark:border-red-800 dark:text-red-400"
                          >
                            {cancellingId === order.id ? 'Cancelling…' : 'Cancel'}
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </main>

      <Tabs
        label="Waiter screens"
        placement="bottom"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'new', label: 'New order', icon: <span aria-hidden="true" className="text-xl leading-none">＋</span> },
          { key: 'mine', label: 'My orders', icon: <span aria-hidden="true" className="text-xl leading-none">☰</span>, badge: owed || undefined },
        ]}
      />
    </div>
  )
}

function statusLabel(order: StaffOrder): string {
  if (order.status === 'CANCELLED') return 'Cancelled'
  if (order.status === 'PAID') return order.collectedAt ? 'Paid · picked up' : 'Paid · awaiting pickup'
  return order.collectedAt ? 'Picked up · owed' : 'Sent · owed'
}

function statusTone(order: StaffOrder): BadgeTone {
  if (order.status === 'CANCELLED') return 'neutral'
  if (order.status === 'PAID') return 'success'
  return 'warning'
}
