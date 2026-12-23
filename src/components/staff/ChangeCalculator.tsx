'use client'

import { useState } from 'react'
import { changeDue } from '../../lib/money'
import { formatPrice } from './format'

/** C11: optional "Cash received" that shows the change. Only on this screen; never sent or stored. */
export function ChangeCalculator({ totalCents, currency }: { totalCents: number; currency: string }) {
  const [received, setReceived] = useState('')
  const result = changeDue(totalCents, received)
  return (
    <div className="my-3 flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-sm">
        Cash received
        <input
          inputMode="decimal"
          value={received}
          onChange={(e) => setReceived(e.target.value)}
          placeholder="optional"
          aria-label="Cash received"
          className="w-28 rounded bg-white/10 px-3 py-2 text-base"
        />
      </label>
      {result && (
        <span role="status" className={`text-lg font-bold ${result.kind === 'short' ? 'text-red-300' : 'text-emerald-300'}`}>
          {result.kind === 'short' ? `Short by ${formatPrice(result.cents, currency)}` : result.cents === 0 ? 'Exact' : `Change ${formatPrice(result.cents, currency)}`}
        </span>
      )}
    </div>
  )
}
