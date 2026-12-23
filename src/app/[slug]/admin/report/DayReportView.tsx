'use client'

import { useEffect, useState } from 'react'
import { formatPrice } from '../../../../components/staff/format'
import type { DayReport } from '../../../../lib/dayReport'

/** D3: any day's full report, with the check line and a CSV download. */
export function DayReportView({ slug, currency, initialDay }: { slug: string; currency: string; initialDay: string }) {
  const [day, setDay] = useState(initialDay)
  const [report, setReport] = useState<DayReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const price = (cents: number) => formatPrice(cents, currency)

  useEffect(() => {
    if (!day) return
    let cancelled = false
    setError(null)
    fetch(`/api/admin/report?slug=${encodeURIComponent(slug)}&period=day&day=${day}`)
      .then(async (response) => {
        const body = await response.json()
        if (cancelled) return
        if (response.ok) setReport(body.report as DayReport)
        else setError(body.error ?? 'Could not load the report.')
      })
      .catch(() => !cancelled && setError('No connection. Try again.'))
    return () => {
      cancelled = true
    }
  }, [slug, day])

  const cell = 'py-2 pr-3'
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-sm">
          Day{' '}
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded border border-black/20 bg-transparent px-2 py-2 text-base dark:border-white/20" />
        </label>
        {report && (
          <a href={`/api/admin/report/csv?slug=${encodeURIComponent(slug)}&day=${day}`} className="rounded border border-black/20 px-3 py-2 text-sm dark:border-white/20">
            Download CSV (Excel)
          </a>
        )}
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {report && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Money taken" value={price(report.moneyTakenCents)} />
            <Stat label="Owed by waiters" value={price(report.owedByWaitersCents)} />
            <Stat label="Paid orders" value={String(report.paidOrders)} />
            <Stat label="Drinks out" value={String(report.drinksOut)} />
            <Stat label="Gifts" value={`${report.gifts.cups} · ${price(report.gifts.valueCents)}`} />
            <Stat label="Staff discount" value={`${report.staffDiscount.orders} · ${price(report.staffDiscount.cents)}`} />
            <Stat label="Voids" value={String(report.voids.length)} />
          </div>

          <p className={`rounded p-3 text-sm font-medium ${report.check.ok ? 'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200' : 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200'}`}>
            Check: {price(report.check.moneyTakenCents)} taken + {price(report.check.giftCents)} gifts + {price(report.check.discountCents)} staff discount ={' '}
            {price(report.check.moneyTakenCents + report.check.giftCents + report.check.discountCents)} · value at list price {price(report.check.listValueCents)} ·{' '}
            <strong>{report.check.ok ? 'OK' : 'Mismatch'}</strong>
          </p>

          <section>
            <h2 className="mb-2 font-semibold">Per drink</h2>
            <table className="w-full border-collapse text-sm">
              <thead><tr className="border-b border-black/10 text-left dark:border-white/10"><th className={cell}>Drink</th><th className={cell}>Paid</th><th className={cell}>Gift</th><th className="py-2">At list price</th></tr></thead>
              <tbody>
                {report.perDrink.map((d) => (
                  <tr key={d.name} className="border-b border-black/5 dark:border-white/5"><td className={cell} dir="auto">{d.name}</td><td className={cell}>{d.paidQty}</td><td className={cell}>{d.giftQty}</td><td className="py-2">{price(d.listValueCents)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>

          <section>
            <h2 className="mb-2 font-semibold">Per staff member</h2>
            <table className="w-full border-collapse text-sm">
              <thead><tr className="border-b border-black/10 text-left dark:border-white/10"><th className={cell}>Name</th><th className={cell}>Paid orders</th><th className={cell}>Money</th><th className="py-2">Owed</th></tr></thead>
              <tbody>
                {report.perStaff.map((s) => (
                  <tr key={s.name} className="border-b border-black/5 dark:border-white/5"><td className={cell} dir="auto">{s.name}</td><td className={cell}>{s.paidOrders}</td><td className={cell}>{price(s.moneyCents)}</td><td className="py-2">{price(s.owedCents)}</td></tr>
                ))}
              </tbody>
            </table>
          </section>

          {report.voids.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Voids</h2>
              <ul className="space-y-1 text-sm">
                {report.voids.map((v) => (
                  <li key={v.code}>{v.code} · {price(v.totalCents)} · by <span dir="auto">{v.by ?? 'automatic (not collected)'}</span>{v.reason ? <> · <span dir="auto">{v.reason}</span></> : null}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-black/10 p-3 dark:border-white/10">
      <p className="text-xs text-black/60 dark:text-white/60">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  )
}
