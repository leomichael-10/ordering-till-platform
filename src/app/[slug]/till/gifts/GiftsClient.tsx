'use client'

import { useCallback, useEffect, useState } from 'react'
import type { TillGift } from '../../../../components/gifts/OrderGift'
import { formatCairoTime } from '../../../../components/staff/format'
import { QrScanner } from '../../../../components/staff/QrScanner'
import { SessionExpiryGuard } from '../../../../components/staff/SessionExpiryGuard'

/** For a gift with no order (the wheel), or an order a waiter took: scan or type the customer's code. */
export function GiftsClient({ slug, businessName }: { slug: string; businessName: string }) {
  const [code, setCode] = useState('')
  const [gift, setGift] = useState<TillGift | null>(null)
  const [justGiven, setJustGiven] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)

  const find = useCallback(async (text: string) => {
    const wanted = text.trim()
    if (!wanted) return
    setBusy(true)
    setMessage(null)
    setGift(null)
    setJustGiven(false)
    try {
      const response = await fetch(`/api/till/gifts?slug=${encodeURIComponent(slug)}&code=${encodeURIComponent(wanted)}`, { cache: 'no-store' })
      const body = (await response.json()) as { gift?: TillGift; error?: string }
      if (body.gift) setGift(body.gift)
      else setMessage('مافيش هدية بالكود ده هنا · No gift with this code for this business')
    } catch {
      setMessage('لا يوجد إنترنت · No connection. Try again.')
    } finally {
      setBusy(false)
    }
  }, [slug])

  const onScan = useCallback((text: string) => {
    setScanning(false)
    setCode(text)
    find(text)
  }, [find])

  // Opened from the till's own Scan with a gift code.
  useEffect(() => {
    const scanned = new URLSearchParams(window.location.search).get('code')
    if (scanned) onScan(scanned)
  }, [onScan])

  async function give(current: TillGift) {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      const response = await fetch('/api/till/gifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, claimId: current.claimId }),
      })
      if (response.ok) {
        setGift({ ...current, usedAt: new Date().toISOString() })
        setJustGiven(true)
      } else {
        const body = (await response.json()) as { error?: string }
        setMessage(body.error ?? 'That did not work')
        if (response.status === 409) setGift({ ...current, usedAt: new Date().toISOString() })
      }
    } catch {
      setMessage('لا يوجد إنترنت · No connection. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 p-4 text-neutral-100">
      <SessionExpiryGuard slug={slug} />
      <div className="mx-auto max-w-md space-y-4">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold"><span dir="auto">{businessName}</span> · الهدايا Gifts</h1>
          <a href={`/${slug}/till`} className="inline-flex min-h-12 items-center px-3 text-white/70 underline">Till</a>
        </header>

        {scanning ? (
          <QrScanner onResult={onScan} onClose={() => setScanning(false)} />
        ) : (
          <button type="button" onClick={() => setScanning(true)} className="min-h-16 w-full rounded bg-emerald-700 px-4 text-2xl font-bold text-white">
            صوّر الكود · Scan
          </button>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault()
            find(code)
          }}
          className="flex gap-2"
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-label="Gift code"
            placeholder="G-7K4PM"
            autoCapitalize="characters"
            autoComplete="off"
            className="min-w-0 flex-1 rounded bg-white/10 px-3 py-2"
          />
          <button type="submit" disabled={busy} className="rounded bg-white px-4 py-2 font-semibold text-black disabled:opacity-50">Find</button>
        </form>

        {message && <p role="alert" className="rounded bg-amber-400 p-3 text-lg font-semibold text-black">{message}</p>}

        {gift && (
          <section aria-label="Gift" className={`rounded-xl border-4 p-4 ${gift.usedAt && !justGiven ? 'border-red-500' : 'border-emerald-600'}`}>
            <p className="text-3xl font-bold" dir="auto">{gift.gift}</p>
            {gift.needs && <p className="mt-1 text-xl" dir="auto">{gift.needs}</p>}
            <p className="mt-2 text-white/80">
              <span dir="auto">{gift.customerName}</span> · from <span dir="auto">{gift.fromBusiness}</span> · {gift.fromCode}
            </p>
            {gift.usedAt ? (
              <p className={`mt-4 text-2xl font-bold ${justGiven ? 'text-emerald-300' : 'text-red-300'}`}>
                {justGiven ? 'تم، اديله الهدية ✓ · Give the gift' : `اتاخدت قبل كده · Already given ${formatCairoTime(gift.usedAt)}`}
              </p>
            ) : (
              <button type="button" disabled={busy} onClick={() => give(gift)} className="mt-4 min-h-16 w-full rounded-lg bg-amber-400 px-4 text-2xl font-bold text-black disabled:opacity-50">
                اديله الهدية · Give gift
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
