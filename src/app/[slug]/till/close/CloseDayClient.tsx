'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { formatCairoTime, formatPrice } from '../../../../components/staff/format'
import { parseMoneyToCents } from '../../../../lib/money'
import type { DayOrderBrief, DaySummary, PersonTotal } from '../../../../lib/dayClose'
import { SessionExpiryGuard } from '../../../../components/staff/SessionExpiryGuard'

type Close = {
  dayLabel: string
  closedByName: string
  closedAt: string
  countedCents: number
  expectedCents: number
  differenceCents: number
  summary: DaySummary
}

type DayView = {
  day: { label: string; start: string; end: string }
  summary: DaySummary
  close: Close | null
  arrivedAfterClosing: DayOrderBrief[]
}

/** D2: close the business day — expected cash, what is still open, the cash counted, then a fixed record. */
export function CloseDayClient({ slug, currency, businessName }: { slug: string; currency: string; businessName: string }) {
  const [day, setDay] = useState('')
  const [view, setView] = useState<DayView | null>(null)
  const [counted, setCounted] = useState('')
  const [warning, setWarning] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const price = (cents: number) => formatPrice(cents, currency)

  const load = useCallback(async (label: string) => {
    setError(null)
    const query = new URLSearchParams({ slug, ...(label ? { day: label } : {}) })
    try {
      const response = await fetch(`/api/till/day-close?${query}`)
      const body = await response.json()
      if (!response.ok) return setError(body.error ?? 'Could not load this day.')
      setView(body as DayView)
      setDay((body as DayView).day.label)
    } catch {
      setError('No connection. Try again.')
    }
  }, [slug])

  useEffect(() => {
    void load('')
  }, [load])

  const countedCents = parseMoneyToCents(counted)

  async function closeDay(acknowledgeUnpaid: boolean) {
    if (countedCents === null || !view) return
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/till/day-close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, day: view.day.label, countedCents, acknowledgeUnpaid }),
      })
      const body = await response.json()
      if (response.status === 409 && body.warning) {
        setWarning(body.warning)
      } else if (!response.ok && !body.close) {
        setError(body.error ?? 'Could not close the day.')
      } else {
        setWarning(null)
        await load(view.day.label)
      }
    } catch {
      setError('No connection. Nothing was saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const people = (list: PersonTotal[], empty: string) =>
    list.length === 0 ? (
      <p className="text-sm text-white/50">{empty}</p>
    ) : (
      <ul className="space-y-1">
        {list.map((p) => (
          <li key={p.userId} className="flex justify-between gap-3">
            <span dir="auto">{p.name} <span className="text-white/50">({p.orders})</span></span>
            <span className="font-semibold">{price(p.totalCents)}</span>
          </li>
        ))}
      </ul>
    )

  const orders = (title: string, list: DayOrderBrief[]) =>
    list.length > 0 && (
      <section className="rounded border border-white/15 p-3">
        <h3 className="mb-2 font-semibold">{title} ({list.length})</h3>
        <ul className="space-y-1 text-sm">
          {list.map((o) => (
            <li key={o.id} className="flex justify-between gap-3">
              <span>
                {o.code} · {formatCairoTime(o.placedAt)} · <span dir="auto">{o.takenBy ?? 'Customer'}</span>
                {o.reason ? <span className="text-amber-300"> · {o.reason}</span> : null}
              </span>
              <span>{price(o.totalCents)}</span>
            </li>
          ))}
        </ul>
      </section>
    )

  const summary = view?.close ? view.close.summary : view?.summary

  return (
    <main className="mx-auto min-h-screen max-w-2xl bg-neutral-950 p-4 text-white">
      <SessionExpiryGuard slug={slug} />
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h1 className="text-lg font-semibold"><span dir="auto">{businessName}</span> · Close the day</h1>
          <Link href={`/${slug}/till`} className="text-sm text-white/60 underline">Back to the till</Link>
        </div>
        <label className="text-sm">
          Day{' '}
          <input
            type="date"
            value={day}
            onChange={(e) => {
              setDay(e.target.value)
              setWarning(null)
              if (e.target.value) void load(e.target.value)
            }}
            className="rounded bg-white/10 px-2 py-2 text-base"
          />
        </label>
      </header>

      {error && <p role="alert" className="mb-3 rounded bg-red-950 p-2 text-sm text-red-200">{error}</p>}
      {!view && !error && <p className="text-white/60">Loading…</p>}

      {view && summary && (
        <div className="space-y-4">
          {view.close && (
            <p className="rounded bg-emerald-900/50 p-3">
              Closed by <span dir="auto">{view.close.closedByName}</span> at {formatCairoTime(view.close.closedAt)} on {view.close.closedAt.slice(0, 10)}.
              Counted {price(view.close.countedCents)}, expected {price(view.close.expectedCents)}, difference{' '}
              <strong>{price(view.close.differenceCents)}</strong>.
            </p>
          )}

          <section className="rounded border border-white/15 p-3">
            <h3 className="mb-2 font-semibold">Cash expected from each person</h3>
            {people(summary.cashByPerson, 'No paid orders on this day.')}
            <p className="mt-2 flex justify-between border-t border-white/10 pt-2 text-xl font-bold">
              <span>Expected in total</span>
              <span>{price(summary.expectedCents)}</span>
            </p>
          </section>

          <section className="rounded border border-white/15 p-3">
            <h3 className="mb-2 font-semibold">Waiters still owe</h3>
            {people(summary.waitersOwe, 'Nothing. Every waiter order is paid.')}
          </section>

          {orders('Not paid', summary.notPaid)}
          {orders('Paid, not handed over', summary.notHandedOver)}
          {orders('Flagged', summary.flagged)}
          {view.close && orders('Arrived after closing', view.arrivedAfterClosing)}

          {!view.close && (
            <section className="rounded border border-white/15 p-3">
              <label className="block">
                <span className="mb-1 block font-semibold">Cash counted ({currency})</span>
                <input
                  inputMode="decimal"
                  value={counted}
                  onChange={(e) => setCounted(e.target.value)}
                  className="w-full rounded bg-white/10 px-3 py-3 text-base"
                  placeholder="e.g. 1250"
                />
              </label>
              {countedCents !== null && (
                <p className="mt-2 text-lg">
                  Difference: <strong>{price(countedCents - summary.expectedCents)}</strong>
                  {countedCents === summary.expectedCents ? ' (exact)' : countedCents < summary.expectedCents ? ' (short)' : ' (over)'}
                </p>
              )}
              {warning && (
                <div role="alert" className="mt-3 rounded bg-amber-900/60 p-3">
                  <p className="mb-2">{warning}</p>
                  <button type="button" disabled={busy} onClick={() => closeDay(true)} className="min-h-12 rounded bg-amber-500 px-4 font-semibold text-black">
                    Close anyway
                  </button>
                </div>
              )}
              {!warning && (
                <button
                  type="button"
                  disabled={busy || countedCents === null}
                  onClick={() => closeDay(false)}
                  className="mt-3 min-h-12 w-full rounded bg-emerald-600 px-4 text-lg font-semibold disabled:opacity-40"
                >
                  Close the day
                </button>
              )}
            </section>
          )}
        </div>
      )}
    </main>
  )
}
