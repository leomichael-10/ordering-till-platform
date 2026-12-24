'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { OrderPad } from '../../../components/staff/OrderPad'
import { PrintTicket } from '../../../components/staff/PrintTicket'
import { QrScanner } from '../../../components/staff/QrScanner'
import { VoidDialog } from '../../../components/staff/VoidDialog'
import { ChangeCalculator } from '../../../components/staff/ChangeCalculator'
import { detectCamera, shouldOfferScan, WIDE_SCREEN_QUERY } from '../../../lib/qrDecoder'
import { OfflineStatus } from '../../../components/staff/OfflineStatus'
import { FailedOrdersPanel } from '../../../components/staff/FailedOrdersPanel'
import { OrderEditor } from '../../../components/staff/OrderEditor'
import { SignOutButton } from '../../../components/staff/SignOutButton'
import { formatCairoTime, formatPrice, takenByLabel, type StaffOrder } from '../../../components/staff/format'
import { loadSnapshot, saveSnapshot } from '../../../lib/offline/snapshot'
import { useOfflineSync } from '../../../lib/offline/useOfflineSync'
import { createPrintPoller } from '../../../lib/printPoller'
import { LIST_POLL_MS, PRINT_POLL_MS } from '../../../lib/tillPolling'
import { removeQueuedTillAction, saveQueuedTillAction } from '../../../lib/offline/tillActionQueue'
import { SessionExpiryGuard } from '../../../components/staff/SessionExpiryGuard'
import { giftOfferFor } from '../../../lib/gifts'
import { OrderGift } from '../../../components/gifts/OrderGift'


type PrintJob = { order: StaffOrder; manual: boolean }

type TillLists = {
  toPay: StaffOrder[]
  toHandOver: StaffOrder[]
  waiters: { id: string; name: string; totalCents: number; orders: StaffOrder[] }[]
  done: StaffOrder[]
  currentEventId: string | null
  counts: { toPay: number; toHandOver: number; waiters: number; done: number }
}
const EMPTY_LISTS: TillLists = { toPay: [], toHandOver: [], waiters: [], done: [], currentEventId: null, counts: { toPay: 0, toHandOver: 0, waiters: 0, done: 0 } }

function minutesWaiting(placedAt: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(placedAt).getTime()) / 60_000))
  return minutes < 1 ? 'just now' : `${minutes} min`
}

/** A short alert beep for an order that just arrived late (B7) — synthesized, so it needs no
 *  audio file and still works with the till offline. Silently does nothing if the browser
 *  blocks audio before any user interaction, or has no Web Audio API at all. */
function playLateArrivalSound() {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.frequency.value = 880
    gain.gain.value = 0.2
    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.start()
    oscillator.stop(ctx.currentTime + 0.3)
    oscillator.onended = () => ctx.close()
  } catch {
    // No audio available — the visible "Arrived late" card still shows either way.
  }
}

/**
 * The cashier's laptop. Three jobs on one screen:
 *  1. Scan the QR a customer shows (camera, USB scanner or typed code) and hand the order over.
 *  2. Ring up orders for people in the line ("Cash taken").
 *  3. With "Print on this laptop" on, print every new paid order as it arrives — waiters' and
 *     the counter's. The server lets only one till print each order.
 */
export function TillClient({
  slug,
  userId,
  displayName,
  businessName,
  currency,
  role,
}: {
  slug: string
  /** Whoever is signed in right now, recorded on every counter order this device takes so a
   *  sync retried after a sign-out/sign-in never sends it under a different person's name (B9). */
  userId: string
  displayName: string
  businessName: string
  currency: string
  role: 'OWNER' | 'CASHIER'
}) {
  const printerKey = `till-printer:${slug}`
  const [printerOn, setPrinterOn] = useState(false)
  // Tickets waiting to print. Claimed ones are kept on this device until printed, even across a
  // reload or while printing is switched off (C8); a manual "Print again" prints regardless.
  const [printQueue, setPrintQueue] = useState<PrintJob[]>([])
  const [printing, setPrinting] = useState<StaffOrder | null>(null)
  const pendingKey = `till-print-pending:${slug}`
  const lateBusyRef = useRef(new Set<string>())
  const lateKeysRef = useRef(new Map<string, string>())
  const printingManual = useRef(false)
  const seenLateArrivalsRef = useRef(new Set<string>())

  const [offline, setOffline] = useState(false)
  const offlineSync = useOfflineSync()
  const [lists, setLists] = useState<TillLists>(EMPTY_LISTS)
  // Orders left unticked in a waiter's group payment; everything is ticked by default (fix 3).
  const [unticked, setUnticked] = useState<Set<string>>(new Set())
  const [tab, setTab] = useState<'toPay' | 'toHandOver' | 'waiters' | 'done'>('toHandOver')
  const [query, setQuery] = useState('')
  const [cameraOpen, setCameraOpen] = useState(false)
  // C3: laptops (wide screens) and devices without a camera get no Scan button, only the code box.
  const [wideScreen, setWideScreen] = useState(false)
  const [hasCamera, setHasCamera] = useState<boolean | null>(null)
  const canScan = shouldOfferScan({ wide: wideScreen, hasCamera })
  const [found, setFound] = useState<StaffOrder | null>(null)
  const [lookupMessage, setLookupMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [voiding, setVoiding] = useState(false)
  const [lastCounterOrder, setLastCounterOrder] = useState<StaffOrder | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const media = window.matchMedia(WIDE_SCREEN_QUERY)
    const update = () => setWideScreen(media.matches)
    update()
    media.addEventListener('change', update)
    void detectCamera(navigator.mediaDevices).then(setHasCamera)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    setPrinterOn(window.localStorage.getItem(printerKey) === '1')
  }, [printerKey])

  const [pendingLoaded, setPendingLoaded] = useState(false)
  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(pendingKey) ?? '[]') as StaffOrder[]
      if (saved.length > 0) setPrintQueue((queue) => [...saved.map((order) => ({ order, manual: false })), ...queue])
    } catch {
      // A corrupt entry is ignored; the server still has every unclaimed job.
    }
    setPendingLoaded(true)
  }, [pendingKey])

  useEffect(() => {
    if (!pendingLoaded) return
    const claimed = [...(printing && !printingManual.current ? [printing] : []), ...printQueue.filter((job) => !job.manual).map((job) => job.order)]
    window.localStorage.setItem(pendingKey, JSON.stringify(claimed))
  }, [printQueue, printing, pendingKey, pendingLoaded])

  function togglePrinter() {
    const next = !printerOn
    window.localStorage.setItem(printerKey, next ? '1' : '0')
    setPrinterOn(next)
  }

  // --- Recent orders list -------------------------------------------------------------
  const loadRecent = useCallback(async () => {
    const snapshotKey = `till-recent:${slug}`
    try {
      const response = await fetch(`/api/till/orders?slug=${encodeURIComponent(slug)}`)
      if (response.status === 401) {
        window.location.href = `/${slug}/staff`
        return
      }
      if (!response.ok) throw new Error()
      const next = (await response.json()) as TillLists
      setLists(next)
      setOffline(false)
      await saveSnapshot(snapshotKey, next)
    } catch {
      setOffline(true)
      const snapshot = await loadSnapshot<TillLists>(snapshotKey)
      if (snapshot && 'toHandOver' in snapshot.data) setLists(snapshot.data)
    }
  }, [slug])

  useEffect(() => {
    loadRecent()
    const timer = setInterval(loadRecent, LIST_POLL_MS)
    return () => clearInterval(timer)
  }, [loadRecent])

  // Claims the right to resolve one order's print job (a first print, or a reprint). Shared by
  // the auto-print poller below and the Arrived-late buttons (B7): only the caller that gets
  // print:true back should ever push it onto the print queue.
  // Throws when there is no definite answer (network, timeout, server error), so the caller can
  // retry with the same key (C8).
  const claimPrintJob = useCallback(
    async (orderId: string, claimKey: string): Promise<boolean> => {
      const claim = await fetch(`/api/till/orders/${orderId}/printed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, claimKey }),
        signal: AbortSignal.timeout(8000),
      })
      if (claim.status >= 500) throw new Error(`Server error (${claim.status})`)
      if (!claim.ok) return false
      return ((await claim.json()) as { print: boolean }).print
    },
    [slug]
  )

  const printerOnRef = useRef(printerOn)
  printerOnRef.current = printerOn
  const pollerRef = useRef<ReturnType<typeof createPrintPoller<StaffOrder>> | null>(null)
  if (pollerRef.current === null) {
    pollerRef.current = createPrintPoller<StaffOrder>({
      fetchQueue: async () => {
        const response = await fetch(`/api/till/print-queue?slug=${encodeURIComponent(slug)}`, { signal: AbortSignal.timeout(8000) })
        if (!response.ok) throw new Error()
        return ((await response.json()) as { orders: StaffOrder[] }).orders
      },
      claim: (orderId, claimKey) => claimPrintJob(orderId, claimKey),
      onClaimed: (order) => setPrintQueue((queue) => [...queue, { order, manual: false }]),
    })
  }

  // --- Automatic printing -------------------------------------------------------------
  useEffect(() => {
    if (!printerOn) return
    const poll = () => pollerRef.current?.poll(() => printerOnRef.current)
    poll()
    const timer = setInterval(poll, PRINT_POLL_MS)
    return () => clearInterval(timer)
  }, [printerOn])

  // --- Arrived-late orders (B7): need a staff decision instead of auto-printing -------
  const lateArrivals = lists.toHandOver.filter((o) => o.arrivedLate && !o.printedAt)

  useEffect(() => {
    const unseen = lateArrivals.filter((o) => !seenLateArrivalsRef.current.has(o.id))
    if (unseen.length === 0) return
    for (const o of unseen) seenLateArrivalsRef.current.add(o.id)
    playLateArrivalSound()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lateArrivals.map((o) => o.id).join(',')])

  // The late-arrival buttons: a tap that gets no answer can simply be tapped again (C8).
  async function resolveLateArrival(order: StaffOrder, print: boolean) {
    if (lateBusyRef.current.has(order.id)) return
    lateBusyRef.current.add(order.id)
    try {
      const key = lateKeysRef.current.get(order.id) ?? crypto.randomUUID()
      lateKeysRef.current.set(order.id, key)
      const won = await claimPrintJob(order.id, key)
      lateKeysRef.current.delete(order.id)
      // "Already made" claims the same job so it never reappears, but prints nothing.
      if (won && print) setPrintQueue((queue) => [...queue, { order, manual: false }])
      loadRecent()
    } catch {
      setLookupMessage('No answer from the server. Tap again.')
    } finally {
      lateBusyRef.current.delete(order.id)
    }
  }

  useEffect(() => {
    if (printing || printQueue.length === 0) return
    const next = printQueue[0]
    if (!next.manual && !printerOn) return
    printingManual.current = next.manual
    setPrinting(next.order)
    setPrintQueue((queue) => queue.slice(1))
  }, [printing, printQueue, printerOn])

  useEffect(() => {
    if (!printing) return
    // Give React a moment to put the ticket on the page, then print it. With Chrome started
    // with --kiosk-printing this goes straight to the default printer with no dialog.
    const timer = setTimeout(() => {
      window.print()
      setPrinting(null)
      loadRecent()
    }, 150)
    return () => clearTimeout(timer)
  }, [printing, loadRecent])

  function printAgain(order: StaffOrder) {
    setPrintQueue((queue) => [{ order, manual: true }, ...queue])
  }

  // --- Lists (C4) ---------------------------------------------------------------------
  function orderButton(order: StaffOrder, showItems = false) {
    return (
      <button
        type="button"
        onClick={() => {
          setFound(order)
          setEditing(false)
          setLookupMessage(null)
        }}
        className="w-full rounded border border-white/10 p-2 text-left"
      >
        <span className="flex justify-between font-semibold">
          <span>
            {order.code}
            {order.eventId !== lists.currentEventId && order.eventName && (
              <span className="ml-2 rounded bg-amber-500/20 px-1 text-xs text-amber-200" dir="auto">{order.eventName}</span>
            )}
          </span>
          <span>{formatPrice(order.totalCents, currency)}</span>
        </span>
        {showItems && (
          <span className="block text-sm">{order.lines.map((line) => `${line.qty}× ${line.nameSnapshot}`).join(', ')}</span>
        )}
        <span className="block text-xs text-white/60">
          {takenByLabel(order)} · {formatCairoTime(order.placedAt)} · {minutesWaiting(order.placedAt)} ·{' '}
          {order.status === 'CANCELLED'
            ? 'cancelled'
            : order.collectedAt
              ? 'handed over'
              : order.status !== 'PAID'
                ? 'not paid'
                : order.printedAt
                  ? 'printed, waiting'
                  : 'waiting to print'}
        </span>
      </button>
    )
  }

  function selectedOf(waiter: TillLists['waiters'][number]) {
    return waiter.orders.filter((order) => !unticked.has(order.id))
  }

  async function payWaiter(waiter: TillLists['waiters'][number]) {
    const selected = selectedOf(waiter)
    if (busy || selected.length === 0) return
    const shownTotal = selected.reduce((sum, order) => sum + order.totalCents, 0)
    setBusy(true)
    try {
      const response = await fetch(`/api/till/waiters/${waiter.id}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, orders: selected.map((order) => ({ id: order.id, version: order.version })), expectedTotalCents: shownTotal }),
      })
      const body = await response.json()
      if (response.ok) setLookupMessage(`Cash taken from ${waiter.name}: ${formatPrice(body.totalCents, currency)}.`)
      else if (response.status === 409) setLookupMessage(`${body.error} ${waiter.name} now owes ${formatPrice(body.totalCents, currency)} in total.`)
      else setLookupMessage(body.error ?? 'That did not work')
      loadRecent()
    } catch {
      setLookupMessage('Taking a waiter\'s cash needs an internet connection. Nothing was changed.')
    } finally {
      setBusy(false)
    }
  }

  // --- Scan / look up -----------------------------------------------------------------
  async function lookup(text: string) {
    if (!text.trim()) return
    // A customer's gift code scanned here opens the Gifts page (order codes have a two-character prefix).
    if (giftOfferFor(slug) && /^g-/i.test(text.trim())) {
      window.location.href = `/${slug}/till/gifts?code=${encodeURIComponent(text.trim())}`
      return
    }
    setLookupMessage(null)
    setFound(null)
    setEditing(false)
    try {
      const response = await fetch(`/api/till/lookup?slug=${encodeURIComponent(slug)}&q=${encodeURIComponent(text)}`)
      const body = await response.json()
      if (response.ok) {
        setFound(body as StaffOrder)
        setQuery('')
      } else {
        setLookupMessage(body.error ?? 'Not an order for this business')
      }
    } catch {
      setLookupMessage('No connection. Try again.')
    }
  }

  function openScanner() {
    setFound(null)
    setEditing(false)
    setLookupMessage(null)
    setCameraOpen(true)
  }

  // The camera is blocked or missing: the message stays on screen and the code box is ready (C2).
  const onCameraBlocked = useCallback(() => {
    inputRef.current?.focus()
  }, [])

  const onScan = useCallback(
    (text: string) => {
      setCameraOpen(false)
      lookup(text)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slug]
  )

  async function act(path: 'hand-over' | 'hand-over/undo' | 'pay' | 'void', extra?: Record<string, unknown>) {
    if (!found || busy) return
    setBusy(true)
    // Pay and hand-over on an order already on the server queue and retry like any other
    // offline action (B8); voiding (and, once built, group payment) always needs a real
    // answer from the server, so it never queues — it only ever runs while connected.
    const queueable = path === 'pay' || path === 'hand-over'
    const orderId = found.id
    const version = found.version
    let savedLocally = true
    if (queueable) {
      savedLocally = await saveQueuedTillAction({
        orderId, slug, version, action: path, queuedAt: new Date().toISOString(),
        tappedByUserId: userId,
        ...(path === 'pay' ? { expectedTotalCents: found.totalCents } : {}),
      })
    }
    try {
      const response = await fetch(`/api/till/orders/${orderId}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug, version,
          ...(queueable ? { tappedByUserId: userId } : {}),
          ...(path === 'pay' ? { expectedTotalCents: found.totalCents } : {}),
          ...extra,
        }),
      })
      const body = await response.json()
      if (response.ok) {
        // Succeeded outright — this queued copy (if any) is no longer needed.
        if (queueable) await removeQueuedTillAction(orderId, path)
        setFound(body as StaffOrder)
        setLookupMessage(
          path === 'hand-over'
            ? 'Handed over.'
            : path === 'hand-over/undo'
              ? 'Hand-over undone.'
              : path === 'pay'
                ? 'Paid. It will print now.'
                : 'Voided.'
        )
      } else {
        if (body.order) setFound(body.order as StaffOrder)
        const alreadyDone = queueable && (path === 'pay' ? body.order?.status === 'PAID' : Boolean(body.order?.collectedAt))
        if (queueable && alreadyDone) {
          // The goal state is already true — nothing lost, remove it (B8's "count it once").
          await removeQueuedTillAction(orderId, path)
        } else if (queueable) {
          // A real, unresolved conflict, or a stale version left by a sibling action for this
          // same order: leave it queued (never dropped silently, point 1) and let the sync
          // loop's own resend logic self-heal a stale version or surface a real one visibly
          // in FailedOrdersPanel (points 2 and 3) — right away, not on the next backoff tick.
          offlineSync.refresh()
        }
        setLookupMessage(body.error ?? 'That did not work')
      }
      loadRecent()
    } catch {
      if (queueable) {
        if (!savedLocally) {
          // Neither the live request nor the local save worked: this action is NOT safe
          // anywhere. Never claim otherwise (point 7).
          setLookupMessage('Could not save this on this device. Check the connection and try again — nothing was changed.')
        } else {
          // Saved above, before the attempt — the sync loop sends it once the connection
          // returns, even if this tab closes before then.
          offlineSync.refresh()
          setLookupMessage(
            `No connection. Saved on this device — it will ${path === 'pay' ? 'charge' : 'hand over'} automatically once the connection returns.`
          )
        }
      } else {
        setLookupMessage(
          `${path === 'void' ? 'Voiding' : 'Undoing a hand-over'} needs an internet connection. Nothing was changed. Try again once connected.`
        )
      }
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  function startVoid() {
    if (!found || busy) return
    setVoiding(true)
  }

  return (
    <div className="min-h-screen bg-neutral-950 p-4 text-neutral-100">
      <SessionExpiryGuard slug={slug} />
      <style>{`
        #print-area { display: none; }
        @media print {
          @page { size: 80mm auto; margin: 3mm; }
          body * { visibility: hidden !important; }
          #print-area, #print-area * { visibility: visible !important; }
          #print-area { display: block; position: absolute; left: 0; top: 0; width: 74mm; }
        }
      `}</style>
      <VoidDialog
        order={voiding ? found : null}
        currency={currency}
        busy={busy}
        onClose={() => setVoiding(false)}
        onVoid={(reason) => {
          setVoiding(false)
          act('void', reason ? { reason } : {})
        }}
      />
      <div id="print-area">{printing && <PrintTicket order={printing} businessName={businessName} currency={currency} />}</div>

      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h1 className="text-lg font-semibold"><span dir="auto">{businessName}</span> · Till</h1>
          <p className="text-sm text-white/60">Signed in as <span dir="auto">{displayName}</span></p>
          <OfflineStatus status={offlineSync} className="text-xs text-white/40" />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePrinter}
            className={`rounded px-3 py-2 text-sm font-semibold ${printerOn ? 'bg-emerald-600 text-white' : 'bg-white/10'}`}
          >
            {printerOn ? 'Printing on this laptop: on' : 'Printing on this laptop: off'}
          </button>
          <a href={`/${slug}/till/kitchen`} className="rounded px-3 py-2 text-sm text-white/60 underline">Kitchen screen</a>
          {giftOfferFor(slug) && <a href={`/${slug}/till/gifts`} className="rounded px-3 py-2 text-sm text-white/60 underline">Gifts</a>}
          <a href={`/${slug}/till/close`} className="rounded px-3 py-2 text-sm text-white/60 underline">Close the day</a>
          <SignOutButton slug={slug} className="rounded px-3 py-2 text-sm text-white/60 underline" />
        </div>
      </header>
      {offline && <p className="mb-3 rounded bg-amber-500/20 p-2 text-sm text-amber-200">Offline. Reconnecting…</p>}
      {!printerOn && printQueue.some((job) => !job.manual) && (
        <p className="mb-3 rounded bg-amber-500/20 p-2 text-sm text-amber-200">
          {printQueue.filter((job) => !job.manual).length} ticket(s) claimed by this laptop are waiting to print. Turn printing on to print them.
        </p>
      )}
      <FailedOrdersPanel
        orders={offlineSync.pending.filter((order) => order.lastError)}
        collects={offlineSync.pendingCollects.filter((c) => c.lastError)}
        tillActions={offlineSync.pendingTillActions.filter((a) => a.lastError)}
        currency={currency}
        onRetry={offlineSync.refresh}
      />

      {lateArrivals.length > 0 && (
        <ul className="mb-4 space-y-2">
          {lateArrivals.map((order) => (
            <li key={order.id} className="rounded border-2 border-red-500 bg-red-950/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-lg font-bold text-red-200">Arrived late — {order.code}</p>
                  <p className="text-sm text-red-200/80">
                    {takenByLabel(order)} · taken at {formatCairoTime(order.placedAt)} ·{' '}
                    {order.lines.reduce((n, l) => n + l.qty, 0)} items
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => resolveLateArrival(order, true)}
                    className="rounded bg-white px-3 py-2 text-sm font-semibold text-black"
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveLateArrival(order, false)}
                    className="rounded bg-white/15 px-3 py-2 text-sm font-semibold text-white"
                  >
                    Already made
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section>
          <h2 className="mb-2 font-semibold">{canScan ? 'Scan a customer\u2019s QR' : 'Find an order'}</h2>
          {!cameraOpen && canScan && (
            <button type="button" onClick={openScanner} className="mb-3 min-h-16 md:hidden w-full rounded bg-emerald-600 px-4 py-4 text-2xl font-bold text-white">
              Scan
            </button>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              lookup(query)
            }}
            className="mb-2 flex gap-2"
          >
            <input
              ref={inputRef}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scan, or type the code (e.g. 4K7P)"
              className="min-w-0 flex-1 rounded bg-white/10 px-3 py-2"
            />
            <button type="submit" className="rounded bg-white px-3 py-2 font-semibold text-black">
              Find
            </button>
          </form>
          {cameraOpen && <QrScanner onResult={onScan} onClose={() => setCameraOpen(false)} onBlocked={onCameraBlocked} />}

          {lookupMessage && <p className="my-2 text-sm text-amber-200">{lookupMessage}</p>}

          {found && editing && (
            <OrderEditor
              key={found.id + ':' + found.version}
              order={found}
              slug={slug}
              currency={currency}
              onSaved={(order, message) => {
                setFound(order)
                setEditing(false)
                setLookupMessage(message ?? null)
                loadRecent()
              }}
              onCancel={() => setEditing(false)}
            />
          )}

          {found && !editing && (
            <div className="mt-3 rounded border border-white/15 p-3">
              <p className="text-3xl font-bold tracking-wider">{found.code}</p>
              <p className="text-sm text-white/60">
                {takenByLabel(found)} · {formatCairoTime(found.placedAt)}
                {found.eventId !== lists.currentEventId && found.eventName ? ` · from ${found.eventName}` : ''}
              </p>
              {found.collectedAt && (
                <p className="mt-2 rounded bg-red-500/20 p-2 text-sm font-semibold text-red-200">
                  Already handed over at {formatCairoTime(found.collectedAt)}{found.collectedBy ? ` by ${found.collectedBy}` : ''}
                </p>
              )}
              {found.status === 'CANCELLED' && (
                <p className="mt-2 rounded bg-red-500/20 p-2 text-sm">
                  Cancelled{found.cancelReason ? ` — ${found.cancelReason}` : ''}
                </p>
              )}
              {found.offlineTotalCents !== null && found.offlineTotalCents !== found.totalCents && (
                <p className="mt-2 rounded bg-amber-500/20 p-2 text-sm text-amber-200">
                  This order sat offline: staff saw {formatPrice(found.offlineTotalCents, currency)}, but it is now{' '}
                  {formatPrice(found.totalCents, currency)} (a price or availability change while it was offline).
                </p>
              )}
              <ul className="my-3 space-y-1 text-lg">
                {found.lines.map((line, i) => (
                  <li key={i}>
                    {line.qty}× <span dir="auto">{line.nameSnapshot}</span>
                  </li>
                ))}
              </ul>
              <dl className="mb-1 grid max-w-xs grid-cols-2 gap-1 text-sm text-white/70">
                <dt>Subtotal</dt><dd className="text-right">{formatPrice(found.subtotalCents, currency)}</dd>
                {found.giftCents > 0 && (<><dt>Gifts</dt><dd className="text-right">−{formatPrice(found.giftCents, currency)}</dd></>)}
                {found.discountCents > 0 && (<><dt>Discount</dt><dd className="text-right">−{formatPrice(found.discountCents, currency)}</dd></>)}
              </dl>
              <p className="mb-3 text-xl font-bold">
                {formatPrice(found.totalCents, currency)} · {found.status === 'PAID' ? 'paid' : 'not paid yet'}
              </p>
              {canScan && found.status === 'PAID' && found.paidAt && Date.now() - new Date(found.paidAt).getTime() < 120_000 && (
                <button type="button" onClick={openScanner} className="mb-3 min-h-16 w-full rounded bg-emerald-600 px-4 py-4 text-2xl font-bold text-white md:hidden">
                  Scan next
                </button>
              )}
              {giftOfferFor(slug) && (
                <OrderGift
                  key={`gift-${found.id}`}
                  slug={slug}
                  order={found}
                  onChanged={(order) => {
                    setFound(order)
                    loadRecent()
                  }}
                />
              )}
              {found.status === 'PLACED' && <ChangeCalculator key={found.id} totalCents={found.totalCents} currency={currency} />}
              <div className="flex flex-wrap gap-2">
                {!found.collectedAt && (found.status === 'PAID' || (found.status === 'PLACED' && found.takenBy?.role === 'WAITER')) && (
                  <button type="button" disabled={busy} onClick={() => act('hand-over')} className="rounded bg-emerald-600 px-4 py-3 font-semibold text-white">
                    Hand over
                  </button>
                )}
                {found.collectedAt && Date.now() - new Date(found.collectedAt).getTime() < 60_000 && (
                  <button type="button" disabled={busy} onClick={() => act('hand-over/undo')} className="rounded bg-white/10 px-4 py-3 font-semibold text-white">
                    Undo hand-over
                  </button>
                )}
                {found.status === 'PLACED' && (
                  <button type="button" disabled={busy} onClick={() => act('pay')} className="rounded bg-emerald-600 px-4 py-3 font-semibold text-white">
                    Cash taken · {formatPrice(found.totalCents, currency)}
                  </button>
                )}
                {(found.status === 'PLACED' || found.status === 'CLAIMED') && (
                  <button type="button" disabled={busy} onClick={() => setEditing(true)} className="rounded bg-white/10 px-4 py-3 font-semibold">
                    Edit
                  </button>
                )}
                {found.status === 'PAID' && (
                  <button type="button" onClick={() => printAgain(found)} className="rounded bg-white/10 px-4 py-3">
                    Print again
                  </button>
                )}
              </div>
              {/* C10: away from the cash buttons, and it opens a dialog first. */}
              {found.status !== 'CANCELLED' && (role === 'OWNER' || !found.collectedAt) && (
                <div className="mt-6 flex justify-end border-t border-white/10 pt-3">
                  <button type="button" disabled={busy} onClick={startVoid} className="min-h-12 rounded border border-red-500/60 px-4 text-sm font-semibold text-red-300">
                    Void this order…
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-2 font-semibold">Order for the line</h2>
          {lastCounterOrder && (
            <p className="mb-3 rounded bg-emerald-600/20 p-2 text-sm">
              Saved {lastCounterOrder.code} · {formatPrice(lastCounterOrder.totalCents, currency)}
            </p>
          )}
          <OrderPad
            slug={slug}
            currency={currency}
            compact
            canGift
            takenByName={displayName}
            takenByUserId={userId}
            onLocalTicketReady={(order) => setPrintQueue((queue) => [...queue, { order, manual: true }])}
            onPlaced={(order) => {
              setLastCounterOrder(order)
              loadRecent()
            }}
          />
        </section>

        <section>
          <div role="tablist" className="mb-2 flex flex-wrap gap-2">
            {([
              ['toPay', 'To pay', lists.counts.toPay],
              ['toHandOver', 'To hand over', lists.counts.toHandOver],
              ['waiters', 'Waiters', lists.counts.waiters],
              ['done', 'Done', lists.counts.done],
            ] as const).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`rounded px-3 py-2 text-sm font-semibold ${tab === key ? 'bg-white text-black' : 'bg-white/10'}`}
              >
                {label} ({count})
              </button>
            ))}
          </div>

          {tab === 'waiters' ? (
            <ul className="space-y-3">
              {lists.waiters.map((waiter) => (
                <li key={waiter.id} className="rounded border border-white/10 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold"><span dir="auto">{waiter.name}</span> owes {formatPrice(waiter.totalCents, currency)} ({waiter.orders.length})</span>
                    <button
                      type="button"
                      disabled={busy || selectedOf(waiter).length === 0}
                      onClick={() => payWaiter(waiter)}
                      className="rounded bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      Cash taken · {formatPrice(selectedOf(waiter).reduce((sum, order) => sum + order.totalCents, 0), currency)} ({selectedOf(waiter).length})
                    </button>
                  </div>
                  <ChangeCalculator totalCents={selectedOf(waiter).reduce((sum, order) => sum + order.totalCents, 0)} currency={currency} />
                  <ul className="mt-2 space-y-1">
                    {waiter.orders.map((order) => (
                      <li key={order.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Include ${order.code}`}
                          className="h-6 w-6"
                          checked={!unticked.has(order.id)}
                          onChange={(e) =>
                            setUnticked((current) => {
                              const next = new Set(current)
                              if (e.target.checked) next.delete(order.id)
                              else next.add(order.id)
                              return next
                            })
                          }
                        />
                        <div className="flex-1">{orderButton(order)}</div>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {lists.waiters.length === 0 && <li className="text-sm text-white/50">No waiter owes anything.</li>}
            </ul>
          ) : (
            <ul className="space-y-2">
              {lists[tab].map((order) => (
                <li key={order.id}>{orderButton(order, tab === 'toHandOver')}</li>
              ))}
              {lists[tab].length === 0 && <li className="text-sm text-white/50">Nothing here.</li>}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
