import { formatCairoTime, formatPrice, takenByLabel, type StaffOrder } from './format'

/** What comes out of the receipt printer for the bar: one ticket per order, sized for 80 mm paper. */
export function PrintTicket({ order, businessName, currency }: { order: StaffOrder; businessName: string; currency: string }) {
  return (
    <div style={{ fontFamily: 'monospace', color: '#000', background: '#fff', fontSize: '12px', lineHeight: 1.35 }}>
      <div style={{ textAlign: 'center', fontWeight: 700 }}>{businessName}</div>
      {order.status === 'CANCELLED' && (
        <div style={{ textAlign: 'center', fontWeight: 700, fontSize: '20px' }}>CANCELLED</div>
      )}
      <div style={{ textAlign: 'center', fontSize: '28px', fontWeight: 700, margin: '4px 0' }}>{order.code}</div>
      <div>{takenByLabel(order)}</div>
      <div>
        {order.status === 'CANCELLED'
          ? `Cancelled ${formatCairoTime(order.cancelledAt)}${order.cancelReason ? ` — ${order.cancelReason}` : ''}`
          : `Paid ${formatCairoTime(order.paidAt ?? order.placedAt)}`}
      </div>
      <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
      {order.lines.map((line, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', fontWeight: 700 }}>
          <span>{line.qty} x {line.nameSnapshot}{line.isGift ? ' (GIFT)' : ''}</span>
        </div>
      ))}
      <hr style={{ border: 0, borderTop: '1px dashed #000', margin: '6px 0' }} />
      {order.giftCents > 0 && <div>Gift −{formatPrice(order.giftCents, currency)}</div>}
      {order.discountCents > 0 && <div>Staff discount −{formatPrice(order.discountCents, currency)}</div>}
      <div style={{ fontWeight: 700 }}>Total {formatPrice(order.totalCents, currency)} · cash</div>
      {order.note && <div>Note: {order.note}</div>}
    </div>
  )
}
