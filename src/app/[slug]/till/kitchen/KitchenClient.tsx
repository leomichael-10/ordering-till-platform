'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { SessionExpiryGuard } from '../../../../components/staff/SessionExpiryGuard'
import { formatCairoTime, type StaffOrder } from '../../../../components/staff/format'
import { LIST_POLL_MS } from '../../../../lib/tillPolling'

const REQUEST_TIMEOUT_MS = 8000
const UNDO_VISIBLE_MS = 50_000
const LATE_AFTER_MINUTES = 10

function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
}

/**
 * The kitchen's screen: every order to make, oldest first, in letters readable from a distance.
 * It shows the till's own "To hand over" list and uses the same Hand over action, so the two
 * screens always agree. It shows no prices and takes no money.
 */
export function KitchenClient({ slug, businessName }: { slug: string; businessName: string }) {
  const [orders, setOrders] = useState<StaffOrder[] | null>(null)
  const [offline, setOffline] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [undo, setUndo] = useState<StaffOrder | null>(null)
  const [soundOn, setSoundOn] = useState(false)
  const audioRef = useRef<AudioContext | null>(null)
  const seenRef = useRef<Set<string> | null>(null)
  const loadingRef = useRef(false)
  // Goes up on every tap, so a list asked for before the tap can never put the order back.
  const changeRef = useRef(0)

  const beep = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    for (const [offset, frequency] of [[0, 880], [0.25, 1175]] as const) {
      const tone = audio.createOscillator()
      const volume = audio.createGain()
      tone.frequency.value = frequency
      volume.gain.value = 0.4
      tone.connect(volume).connect(audio.destination)
      tone.start(audio.currentTime + offset)
      tone.stop(audio.currentTime + offset + 0.2)
    }
  }, [])

  const load = useCallback(async () => {
    if (loadingRef.current) return
    loadingRef.current = true
    const change = changeRef.current
    try {
      const response = await fetch(`/api/till/orders?slug=${encodeURIComponent(slug)}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (response.status === 401) return // SessionExpiryGuard opens the sign-in page.
      if (!response.ok) throw new Error()
      const next = ((await response.json()) as { toHandOver: StaffOrder[] }).toHandOver
      setOffline(false)
      if (change !== changeRef.current) return
      const seen = seenRef.current
      if (seen && next.some((order) => !seen.has(order.id))) beep()
      seenRef.current = new Set([...(seen ?? []), ...next.map((order) => order.id)])
      setOrders(next)
      setLastUpdated(new Date().toISOString())
    } catch {
      setOffline(true)
    } finally {
      loadingRef.current = false
    }
  }, [slug, beep])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      setNow(Date.now())
      load()
    }, LIST_POLL_MS)
    return () => clearInterval(timer)
  }, [load])

  // Keeps the screen awake where the browser allows it, and asks again after the tab was hidden.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let closed = false
    const keepAwake = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const next = await navigator.wakeLock?.request('screen')
        if (closed) next?.release().catch(() => {})
        else lock = next ?? null
      } catch {
        // Not supported or refused: the device's own sleep setting applies.
      }
    }
    keepAwake()
    document.addEventListener('visibilitychange', keepAwake)
    return () => {
      closed = true
      document.removeEventListener('visibilitychange', keepAwake)
      lock?.release().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!undo) return
    const timer = setTimeout(() => setUndo(null), UNDO_VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [undo])

  // Browsers only allow sound after a tap.
  async function toggleSound() {
    if (soundOn) {
      await audioRef.current?.close()
      audioRef.current = null
      setSoundOn(false)
      return
    }
    audioRef.current = new AudioContext()
    await audioRef.current.resume()
    setSoundOn(true)
    beep()
  }

  async function send(order: StaffOrder, path: 'hand-over' | 'hand-over/undo') {
    if (busyId) return
    setBusyId(order.id)
    setMessage(null)
    try {
      const response = await fetch(`/api/till/orders/${order.id}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, version: order.version }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      const body = await response.json()
      changeRef.current += 1
      if (response.ok && path === 'hand-over') {
        setOrders((current) => current?.filter((o) => o.id !== order.id) ?? null)
        setUndo(body as StaffOrder)
      } else if (response.ok) {
        setUndo(null)
      } else {
        setMessage(`${order.code}: ${body.error ?? 'That did not work'}`)
        if (path === 'hand-over/undo') setUndo(null)
      }
    } catch {
      setMessage(`${order.code}: لا يوجد إنترنت، حاول مرة أخرى · No connection. Try again.`)
    } finally {
      setBusyId(null)
      load()
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 p-4 pb-28 text-neutral-100">
      <SessionExpiryGuard slug={slug} />
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">
          <span dir="auto">{businessName}</span> · المطبخ Kitchen
          {orders && <span className="ml-3 rounded bg-white px-3 py-1 text-black">{orders.length}</span>}
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            className={`rounded px-4 py-2 font-semibold ${soundOn ? 'bg-emerald-700 text-white' : 'bg-amber-400 text-black'}`}
          >
            {soundOn ? 'الصوت يعمل · Sound on' : 'شغّل الصوت · Turn sound on'}
          </button>
          <a href={`/${slug}/till`} className="inline-flex min-h-12 items-center px-3 text-white/70 underline">Till</a>
        </div>
      </header>

      {offline && (
        <p role="alert" className="mb-4 rounded bg-red-600 p-4 text-xl font-bold text-white">
          لا يوجد إنترنت، الطلبات الجديدة لا تظهر · No connection: new orders are not showing.
          {lastUpdated && ` (${formatCairoTime(lastUpdated)})`}
        </p>
      )}
      {message && <p role="alert" className="mb-4 rounded bg-amber-400 p-3 text-lg font-semibold text-black">{message}</p>}

      {orders?.length === 0 && <p className="py-24 text-center text-3xl text-white/60">لا توجد طلبات · No orders</p>}
      {!orders && !offline && <p className="py-24 text-center text-2xl text-white/60">Loading…</p>}

      <ul className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {orders?.map((order) => {
          const minutes = minutesSince(order.placedAt, now)
          const late = minutes >= LATE_AFTER_MINUTES
          return (
            <li
              key={order.id}
              data-testid="kitchen-order"
              className={`rounded-xl border-4 bg-neutral-900 p-4 ${late ? 'border-red-500' : 'border-neutral-700'}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-4xl font-bold tracking-wide">{order.code}</span>
                <span className={`text-xl font-bold ${late ? 'text-red-300' : 'text-white/80'}`}>{minutes} min</span>
              </div>
              <p className="text-lg text-white/80">
                {order.takenBy?.role === 'WAITER' ? 'ويتر Waiter: ' : order.takenBy ? 'الكاشير Counter: ' : 'زبون · Customer'}
                {order.takenBy && <span dir="auto">{order.takenBy.name}</span>} · {formatCairoTime(order.placedAt)}
              </p>
              {order.arrivedLate && !order.printedAt && (
                <p className="mt-2 rounded bg-amber-400 p-2 text-lg font-bold text-black">
                  وصل متأخر، اسأل قبل التحضير · Arrived late: ask if it was already made
                </p>
              )}
              <ul className="my-4 space-y-2 text-2xl font-semibold" dir="rtl">
                {order.lines.map((line) => (
                  <li key={line.id} className="flex gap-3">
                    <span dir="ltr" className="shrink-0 text-amber-300">{line.qty} ×</span>
                    <span dir="auto">{line.nameSnapshot}</span>
                  </li>
                ))}
              </ul>
              {order.note && <p dir="auto" className="mb-4 rounded bg-white/15 p-2 text-xl">{order.note}</p>}
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => send(order, 'hand-over')}
                className="min-h-16 w-full rounded-lg bg-emerald-700 px-4 text-2xl font-bold text-white disabled:opacity-50"
              >
                تم التسليم · Hand over
              </button>
            </li>
          )
        })}
      </ul>

      {undo && (
        <div className="fixed inset-x-4 bottom-4 flex items-center justify-between gap-3 rounded-xl bg-white p-3 text-lg font-semibold text-black shadow-xl">
          <span>تم التسليم · Handed over: {undo.code}</span>
          <button
            type="button"
            disabled={busyId !== null}
            onClick={() => send(undo, 'hand-over/undo')}
            className="rounded bg-black px-5 py-2 text-white disabled:opacity-50"
          >
            تراجع · Undo
          </button>
        </div>
      )}
    </div>
  )
}
