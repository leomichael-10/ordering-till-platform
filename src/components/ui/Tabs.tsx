'use client'

import type { ReactNode } from 'react'

export type TabItem<K extends string> = { key: K; label: string; icon?: ReactNode; badge?: number }

/**
 * A row of tabs. `placement="bottom"` pins it to the bottom of a phone screen, above the
 * iPhone home bar.
 */
export function Tabs<K extends string>({
  items,
  value,
  onChange,
  label,
  placement = 'top',
  className = '',
}: {
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  label: string
  placement?: 'top' | 'bottom'
  className?: string
}) {
  const bottom = placement === 'bottom'
  return (
    <div
      role="tablist"
      aria-label={label}
      className={
        bottom
          ? `fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] ${className}`
          : `flex gap-1 overflow-x-auto ${className}`
      }
    >
      {items.map((item) => {
        const selected = item.key === value
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(item.key)}
            className={
              bottom
                ? `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-sm font-semibold ${selected ? 'text-accent-strong' : 'text-ink-soft'}`
                : `min-h-12 shrink-0 rounded-full px-4 text-base font-semibold ${selected ? 'bg-accent text-accent-fg' : 'bg-muted text-ink'}`
            }
          >
            {item.icon}
            <span>
              {item.label}
              {item.badge ? ` (${item.badge})` : ''}
            </span>
          </button>
        )
      })}
    </div>
  )
}
