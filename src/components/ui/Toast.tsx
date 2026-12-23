'use client'

import { useEffect } from 'react'

/** A short message at the bottom of the screen that hides itself. Announced politely. */
export function Toast({ message, onDone, ms = 4000 }: { message: string | null; onDone: () => void; ms?: number }) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDone, ms)
    return () => clearTimeout(timer)
  }, [message, onDone, ms])

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4">
      {message && <p className="pointer-events-auto rounded-xl bg-ink px-4 py-3 text-base text-surface shadow-lg">{message}</p>}
    </div>
  )
}
