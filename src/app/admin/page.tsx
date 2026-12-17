import Link from 'next/link'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { ADMIN_COOKIE_NAME, requireAdmin } from '../../lib/adminSession'
import { adminOverview, type OverviewPeriod } from '../../lib/overview'
import { ROLE_LABELS } from '../../lib/roles'
import { formatPrice } from '../../components/staff/format'
import { SignOutButton } from './SignOutButton'

export const dynamic = 'force-dynamic'

/**
 * One admin, every business it is linked to: money taken, orders, and how each cashier and
 * waiter is doing, for today (Cairo time) or each business's current event.
 * Daily targets and bonuses will hang off the per-staff rows here once their rules are settled.
 */
export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const cookieValue = (await cookies()).get(ADMIN_COOKIE_NAME)?.value
  let admin
  try {
    admin = await requireAdmin(cookieValue)
  } catch {
    redirect('/admin/sign-in')
  }

  const period: OverviewPeriod = (await searchParams).period === 'event' ? 'event' : 'today'
  const overview = await adminOverview(admin, period)
  const currencies = new Set(overview.businesses.map((b) => b.currency))
  const combinedCurrency = currencies.size === 1 ? [...currencies][0] : null

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-black/10 pb-4 dark:border-white/10">
        <div>
          <h1 className="text-xl font-semibold">All businesses</h1>
          <p className="text-sm text-black/60 dark:text-white/60">Signed in as {admin.displayName}</p>
        </div>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/admin?period=today" className={period === 'today' ? 'font-semibold underline' : ''}>
            Today ({overview.day})
          </Link>
          <Link href="/admin?period=event" className={period === 'event' ? 'font-semibold underline' : ''}>
            Current event
          </Link>
          <SignOutButton />
        </nav>
      </header>

      {overview.businesses.length === 0 ? (
        <p>No business is linked to this admin yet.</p>
      ) : (
        <>
          {combinedCurrency && overview.businesses.length > 1 && (
            <p className="mb-6 text-lg">
              Together: <strong>{formatPrice(overview.combined.salesCents, combinedCurrency)}</strong> from{' '}
              {overview.combined.ordersPaid} paid orders
            </p>
          )}

          <div className="grid gap-8 xl:grid-cols-2">
            {overview.businesses.map((business) => (
              <section key={business.id} className="rounded border border-black/10 p-4 dark:border-white/10">
                <h2 className="text-lg font-semibold">{business.name}</h2>
                <p className="mb-3 text-sm text-black/60 dark:text-white/60">
                  {business.currentEvent
                    ? `Current event: ${business.currentEvent.name}${business.currentEvent.orderingOpen ? '' : ' (self-ordering closed)'}`
                    : 'No current event'}
                </p>

                <div className="mb-4 grid grid-cols-3 gap-3 text-center">
                  <div className="rounded bg-black/5 p-3 dark:bg-white/10">
                    <p className="text-xs text-black/60 dark:text-white/60">Money taken</p>
                    <p className="text-lg font-semibold">{formatPrice(business.stats.salesCents, business.currency)}</p>
                  </div>
                  <div className="rounded bg-black/5 p-3 dark:bg-white/10">
                    <p className="text-xs text-black/60 dark:text-white/60">Paid orders</p>
                    <p className="text-lg font-semibold">{business.stats.ordersPaid}</p>
                  </div>
                  <div className="rounded bg-black/5 p-3 dark:bg-white/10">
                    <p className="text-xs text-black/60 dark:text-white/60">Not handed over</p>
                    <p className="text-lg font-semibold">{business.stats.waitingForHandOver}</p>
                  </div>
                </div>

                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-black/10 text-left dark:border-white/10">
                      <th className="py-1">Staff</th>
                      <th>Role</th>
                      <th className="text-right">Orders</th>
                      <th className="text-right">Sales</th>
                      <th className="text-right" title="Orders with the staff discount, already included in Orders and Sales">With discount</th>
                      <th className="text-right">Handed over</th>
                    </tr>
                  </thead>
                  <tbody>
                    {business.stats.staff.map((row) => (
                      <tr key={row.userId} className="border-b border-black/5 dark:border-white/5">
                        <td className="py-1">
                          {row.displayName}
                          {!row.active && <span className="text-black/50 dark:text-white/50"> (deactivated)</span>}
                        </td>
                        <td>{ROLE_LABELS[row.role]}</td>
                        <td className="text-right">{row.ordersTaken}</td>
                        <td className="text-right">{formatPrice(row.salesCents, business.currency)}</td>
                        <td className="text-right">{row.discountedOrders}</td>
                        <td className="text-right">{row.handedOver}</td>
                      </tr>
                    ))}
                    {business.stats.selfServiceOrders > 0 && (
                      <tr>
                        <td className="py-1 italic" colSpan={2}>Customers ordering on their own phone</td>
                        <td className="text-right">{business.stats.selfServiceOrders}</td>
                        <td className="text-right">{formatPrice(business.stats.selfServiceSalesCents, business.currency)}</td>
                        <td colSpan={2} />
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
