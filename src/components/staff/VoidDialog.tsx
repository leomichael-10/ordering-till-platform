'use client'

import { useState } from 'react'
import { Dialog } from '../ui/Dialog'
import { canSubmitVoid, MAX_VOID_REASON, voidReasonRequired } from '../../lib/voidRules'
import { formatPrice, type StaffOrder } from './format'

/** C10: void an order. A reason is required for a paid order and optional for an unpaid one. */
export function VoidDialog({
  order, currency, busy, onVoid, onClose,
}: {
  order: StaffOrder | null
  currency: string
  busy: boolean
  onVoid: (reason: string) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const required = order ? voidReasonRequired(order.status) : false
  const close = () => {
    setReason('')
    onClose()
  }
  return (
    <Dialog open={order !== null} title={order ? `Void ${order.code}?` : 'Void'} onClose={close}>
      {order && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!canSubmitVoid(order.status, reason)) return
            onVoid(reason.trim())
            setReason('')
          }}
        >
          <p className="mb-3 text-sm text-white/70">
            {formatPrice(order.totalCents, currency)} · {order.status === 'PAID' ? 'paid' : 'not paid'}. The order is cancelled and kept with who voided it and why.
          </p>
          <label className="mb-4 block">
            <span className="mb-1 block text-sm font-medium">Reason {required ? '(required for a paid order)' : '(optional)'}</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={MAX_VOID_REASON}
              rows={3}
              required={required}
              autoFocus
              className="w-full rounded bg-white/10 px-3 py-2 text-base"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={close} className="min-h-12 rounded bg-white/10 px-4 font-semibold">
              Keep the order
            </button>
            <button type="submit" disabled={busy || !canSubmitVoid(order.status, reason)} className="min-h-12 rounded bg-red-600 px-4 font-semibold text-white disabled:opacity-40">
              Void order
            </button>
          </div>
        </form>
      )}
    </Dialog>
  )
}
