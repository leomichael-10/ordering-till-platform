'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'
import { formatPrice } from '../../../../components/staff/format'
import { ROLE_LABELS } from '../../../../lib/roles'
import { DayReportView } from './DayReportView'

type StaffRow = {
  userId: string
  displayName: string
  username: string
  role: 'OWNER' | 'CASHIER' | 'WAITER'
  active: boolean
  ordersTaken: number
  salesCents: number
  discountedOrders: number
  discountedSalesCents: number
  handedOver: number
}

type Report = {
  period: 'today' | 'event'
  day: string
  currentEvent: { id: string; name: string; orderingOpen: boolean } | null
  stats: {
    ordersPaid: number
    salesCents: number
    selfServiceOrders: number
    selfServiceSalesCents: number
    waitingForHandOver: number
    flaggedOrders: number
    staff: StaffRow[]
  }
}

export function ReportClient({ slug, currency }: { slug: string; currency: string }) {
  const setError = useAdminError()
  const [period, setPeriod] = useState<'today' | 'event' | 'day'>('today')
  const [report, setReport] = useState<Report | null>(null)
  const [loading, setLoading] = useState(true)

  async function load(nextPeriod: 'today' | 'event') {
    setLoading(true)
    const response = await fetch(`/api/admin/report?slug=${encodeURIComponent(slug)}&period=${nextPeriod}`)
    if (response.ok) {
      setReport(await response.json())
      setError(null)
    } else {
      setError('Could not load the report.')
    }
    setLoading(false)
  }

  useEffect(() => {
    if (period === 'day') return
    load(period)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period])

  return (
    <div className="max-w-3xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Report</h1>
        <div className="flex gap-2 text-sm">
          {(['today', 'event', 'day'] as const).map((value) => (
            <button
              key={value}
              onClick={() => setPeriod(value)}
              className={`rounded px-3 py-1.5 ${period === value ? 'bg-foreground text-background' : 'border border-black/20 dark:border-white/20'}`}
            >
              {value === 'today' ? 'Today' : value === 'event' ? 'Current event' : 'Any day'}
            </button>
          ))}
        </div>
      </div>

      {period === 'day' ? (
        <DayReportView slug={slug} currency={currency} initialDay={report?.day ?? ''} />
      ) : loading || !report ? (
        <p className="text-sm text-black/60 dark:text-white/60">Loading…</p>
      ) : (
        <>
          <p className="mb-4 text-sm text-black/60 dark:text-white/60">
            {period === 'today' ? report.day : report.currentEvent ? report.currentEvent.name : 'No current event'}
          </p>

          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Sales" value={formatPrice(report.stats.salesCents, currency)} />
            <Stat label="Paid orders" value={String(report.stats.ordersPaid)} />
            <Stat label="Not handed over" value={String(report.stats.waitingForHandOver)} />
            <Stat label="Flagged (offline drift)" value={String(report.stats.flaggedOrders)} />
          </div>

          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-black/10 text-left text-black/60 dark:border-white/10 dark:text-white/60">
                <th className="py-2 pr-2">Staff</th>
                <th className="py-2 pr-2">Role</th>
                <th className="py-2 pr-2">Orders</th>
                <th className="py-2 pr-2">Sales</th>
                <th className="py-2 pr-2">Discounted</th>
                <th className="py-2">Handed over</th>
              </tr>
            </thead>
            <tbody>
              {report.stats.staff.map((row) => (
                <tr key={row.userId} className={`border-b border-black/5 dark:border-white/5 ${row.active ? '' : 'opacity-50'}`}>
                  <td className="py-2 pr-2"><span dir="auto">{row.displayName}</span>{row.active ? '' : ' (deactivated)'}</td>
                  <td className="py-2 pr-2">{ROLE_LABELS[row.role]}</td>
                  <td className="py-2 pr-2">{row.ordersTaken}</td>
                  <td className="py-2 pr-2">{formatPrice(row.salesCents, currency)}</td>
                  <td className="py-2 pr-2">{row.discountedOrders > 0 ? `${row.discountedOrders} (${formatPrice(row.discountedSalesCents, currency)})` : '—'}</td>
                  <td className="py-2">{row.handedOver}</td>
                </tr>
              ))}
              {report.stats.selfServiceOrders > 0 && (
                <tr>
                  <td className="py-2 pr-2 italic" colSpan={2}>Customers ordering on their own phone</td>
                  <td className="py-2 pr-2">{report.stats.selfServiceOrders}</td>
                  <td className="py-2 pr-2">{formatPrice(report.stats.selfServiceSalesCents, currency)}</td>
                  <td colSpan={2} />
                </tr>
              )}
            </tbody>
          </table>
          {report.stats.staff.length === 0 && report.stats.selfServiceOrders === 0 && (
            <p className="mt-3 text-sm text-black/60 dark:text-white/60">No activity yet.</p>
          )}
        </>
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
