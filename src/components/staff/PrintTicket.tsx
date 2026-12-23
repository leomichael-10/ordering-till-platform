import { formatCairoTime, type StaffOrder } from './format'
import { ticketModel } from './printTicketModel'

const rule = { border: 0, borderTop: '1px dashed #000', margin: '6px 0' } as const

/**
 * What comes out of the receipt printer for the bar: one ticket per order, sized for 80 mm paper
 * (C9). Long and Arabic names wrap inside the 74 mm print width; prices stay on the right.
 */
export function PrintTicket({ order, businessName, currency }: { order: StaffOrder; businessName: string; currency: string }) {
  const t = ticketModel(order, currency)
  const when =
    t.payment === 'CANCELLED'
      ? `Cancelled ${formatCairoTime(order.cancelledAt)}${order.cancelReason ? ` — ${order.cancelReason}` : ''}`
      : t.payment === 'PAID'
        ? `Paid ${formatCairoTime(order.paidAt)}`
        : `Taken ${formatCairoTime(order.placedAt)}`
  return (
    <div data-testid="print-ticket" style={{ fontFamily: 'monospace', color: '#000', background: '#fff', fontSize: '12px', lineHeight: 1.35, width: '100%', overflowWrap: 'anywhere' }}>
      <div dir="auto" style={{ textAlign: 'center', fontWeight: 700 }}>{businessName}</div>
      <div style={{ textAlign: 'center', fontSize: '34px', fontWeight: 900, margin: '4px 0', letterSpacing: '1px' }}>{t.code}</div>
      <div
        style={{
          textAlign: 'center', fontSize: '18px', fontWeight: 900, padding: '2px 0', margin: '2px 0 4px',
          border: '2px solid #000', ...(t.payment === 'PAID' ? {} : { background: '#000', color: '#fff' }),
        }}
      >
        {t.payment}
      </div>
      <div dir="auto" style={{ fontWeight: 700 }}>{t.takenBy}</div>
      <div>{when}</div>
      <hr style={rule} />
      {t.lines.map((line, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '6px', fontSize: '14px', fontWeight: 700, marginBottom: '2px' }}>
          <span style={{ minWidth: 0, flex: 1 }}>
            {line.qty} x <span dir="auto">{line.name}</span>
            {line.gift ? ' (GIFT)' : ''}
          </span>
          <span style={{ whiteSpace: 'nowrap' }}>{line.price}</span>
        </div>
      ))}
      <hr style={rule} />
      {t.giftLine && <div>{t.giftLine}</div>}
      {t.discountLine && <div>{t.discountLine}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: '16px' }}>
        <span>Total</span>
        <span>{t.total}</span>
      </div>
      {t.note && (
        <div dir="auto" style={{ marginTop: '4px', fontWeight: 700 }}>
          Note: {t.note}
        </div>
      )}
    </div>
  )
}
