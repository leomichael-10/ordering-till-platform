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
      <label className="flex items-center gap-2 text-base text-ink">
        Cash received
        <input
          inputMode="decimal"
          value={received}
          onChange={(e) => setReceived(e.target.value)}
          placeholder="optional"
          aria-label="Cash received"
          className="min-h-12 w-32 rounded-xl border border-line bg-surface px-3 text-base text-ink"
        />
      </label>
      {result && (
        <span role="status" className={`text-lg font-bold ${result.kind === 'short' ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
          {result.kind === 'short' ? `Short by ${formatPrice(result.cents, currency)}` : result.cents === 0 ? 'Exact' : `Change ${formatPrice(result.cents, currency)}`}
        </span>
      )}
    </div>
  )
}
