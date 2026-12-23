import { prisma } from './prisma'

/** D3: one business day's figures for the owner. Orders count on the day they were taken. */
export type DayReport = {
  moneyTakenCents: number
  owedByWaitersCents: number
  paidOrders: number
  /** Cups handed out on paid orders, gifts included. */
  drinksOut: number
  gifts: { cups: number; valueCents: number }
  staffDiscount: { orders: number; cents: number }
  voids: { code: string; by: string | null; reason: string | null; at: string | null; totalCents: number }[]
  perDrink: { name: string; paidQty: number; giftQty: number; listValueCents: number }[]
  perStaff: { name: string; role: string | null; paidOrders: number; moneyCents: number; owedCents: number }[]
  /** For paid orders: money taken + gifts + staff discount must equal the value at list price. */
  check: { moneyTakenCents: number; giftCents: number; discountCents: number; listValueCents: number; ok: boolean }
}

export async function dayReport(accountId: string, range: { start: Date; end: Date }): Promise<DayReport> {
  const orders = await prisma.order.findMany({
    where: { accountId, placedAt: { gte: range.start, lt: range.end } },
    include: {
      lines: true,
      createdBy: { select: { displayName: true, role: true } },
      cancelledBy: { select: { displayName: true } },
    },
    orderBy: { placedAt: 'asc' },
  })

  const report: DayReport = {
    moneyTakenCents: 0, owedByWaitersCents: 0, paidOrders: 0, drinksOut: 0,
    gifts: { cups: 0, valueCents: 0 }, staffDiscount: { orders: 0, cents: 0 }, voids: [], perDrink: [], perStaff: [],
    check: { moneyTakenCents: 0, giftCents: 0, discountCents: 0, listValueCents: 0, ok: true },
  }
  const drinks = new Map<string, DayReport['perDrink'][number]>()
  const staff = new Map<string, DayReport['perStaff'][number]>()
  const person = (order: (typeof orders)[number]) => {
    const name = order.createdBy?.displayName ?? 'Customer'
    const entry = staff.get(name) ?? { name, role: order.createdBy?.role ?? null, paidOrders: 0, moneyCents: 0, owedCents: 0 }
    staff.set(name, entry)
    return entry
  }

  for (const order of orders) {
    if (order.status === 'CANCELLED') {
      report.voids.push({ code: order.code, by: order.cancelledBy?.displayName ?? null, reason: order.cancelReason, at: order.cancelledAt?.toISOString() ?? null, totalCents: order.totalCents })
      continue
    }
    if (order.status !== 'PAID') {
      if (order.createdBy?.role === 'WAITER') {
        report.owedByWaitersCents += order.totalCents
        person(order).owedCents += order.totalCents
      }
      continue
    }
    report.paidOrders += 1
    report.moneyTakenCents += order.totalCents
    report.gifts.valueCents += order.giftCents
    if (order.discountCents > 0) {
      report.staffDiscount.orders += 1
      report.staffDiscount.cents += order.discountCents
    }
    const who = person(order)
    who.paidOrders += 1
    who.moneyCents += order.totalCents
    for (const line of order.lines) {
      report.drinksOut += line.qty
      report.check.listValueCents += line.unitPriceCents * line.qty
      const drink = drinks.get(line.nameSnapshot) ?? { name: line.nameSnapshot, paidQty: 0, giftQty: 0, listValueCents: 0 }
      if (line.isGift) {
        drink.giftQty += line.qty
        report.gifts.cups += line.qty
      } else {
        drink.paidQty += line.qty
      }
      drink.listValueCents += line.unitPriceCents * line.qty
      drinks.set(line.nameSnapshot, drink)
    }
  }

  report.perDrink = [...drinks.values()].sort((a, b) => b.paidQty + b.giftQty - (a.paidQty + a.giftQty))
  report.perStaff = [...staff.values()].sort((a, b) => b.moneyCents - a.moneyCents)
  report.check.moneyTakenCents = report.moneyTakenCents
  report.check.giftCents = report.gifts.valueCents
  report.check.discountCents = report.staffDiscount.cents
  report.check.ok = report.moneyTakenCents + report.gifts.valueCents + report.staffDiscount.cents === report.check.listValueCents
  return report
}

/**
 * One CSV cell. Text is always quoted; text starting with = + - @ tab or return gets a leading
 * apostrophe so Excel never runs it as a formula. Numbers stay plain numbers.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return ''
  if (typeof value === 'number') return String(value)
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

const money = (cents: number) => (cents / 100).toFixed(2)

/** The report as CSV for Excel: UTF-8 with a byte order mark (Arabic names), CRLF line ends. */
export function dayReportCsv(businessName: string, day: string, report: DayReport, currency: string): string {
  const rows: (string | number | null)[][] = [
    ['Report', businessName], ['Day', day], ['Currency', currency], [],
    ['Money taken', money(report.moneyTakenCents)],
    ['Owed by waiters', money(report.owedByWaitersCents)],
    ['Paid orders', report.paidOrders],
    ['Drinks out', report.drinksOut],
    ['Gift cups', report.gifts.cups], ['Gift value', money(report.gifts.valueCents)],
    ['Staff discount orders', report.staffDiscount.orders], ['Staff discount', money(report.staffDiscount.cents)],
    ['Check', report.check.ok ? 'OK' : 'MISMATCH'],
    ['Check detail', `${money(report.check.moneyTakenCents)} + ${money(report.check.giftCents)} + ${money(report.check.discountCents)} = ${money(report.check.listValueCents)}`],
    [], ['Drink', 'Paid', 'Gift', 'Value at list price'],
    ...report.perDrink.map((d) => [d.name, d.paidQty, d.giftQty, money(d.listValueCents)]),
    [], ['Staff', 'Role', 'Paid orders', 'Money', 'Owed'],
    ...report.perStaff.map((s) => [s.name, s.role ?? 'Customer', s.paidOrders, money(s.moneyCents), money(s.owedCents)]),
    [], ['Void', 'By', 'Reason', 'Total'],
    ...report.voids.map((v) => [v.code, v.by, v.reason, money(v.totalCents)]),
  ]
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
