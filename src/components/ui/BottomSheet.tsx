'use client'

import { useEffect, useRef, type ReactNode } from 'react'

/**
 * A panel that rises from the bottom on phones and sits centred on wider screens. Built on the
 * native <dialog>, so focus is trapped and Escape closes it.
 */
export function BottomSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="mx-auto mb-0 mt-auto max-h-[90dvh] w-full max-w-lg rounded-t-2xl bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/60 md:mb-auto md:rounded-2xl"
    >
      {open && (
        <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="flex min-h-12 min-w-12 items-center justify-center rounded-full text-2xl leading-none hover:bg-muted">
              ×
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}
