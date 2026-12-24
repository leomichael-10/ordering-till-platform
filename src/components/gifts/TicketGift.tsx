'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { HELD_GIFTS_KEY, MAX_HELD_GIFTS, readHeldGifts } from '../../lib/gifts'

type GiftView = {
  state: 'none' | 'later' | 'ready' | 'claimed'
  claim: { token: string; code: string; gifts: { slug: string; businessName: string; gift: string; needs: string | null; used: boolean }[] } | null
  incoming: { gift: string; needs: string | null; conditionMet: boolean; used: boolean } | null
}

function heldGifts(): string[] {
  try {
    return readHeldGifts(window.localStorage.getItem(HELD_GIFTS_KEY))
  } catch {
    return []
  }
}

function holdGift(token: string) {
  try {
    const list = [token, ...heldGifts().filter((held) => held !== token)].slice(0, MAX_HELD_GIFTS)
    window.localStorage.setItem(HELD_GIFTS_KEY, JSON.stringify(list))
  } catch {
    // Storage is blocked: the customer can still show the code.
  }
}

/**
 * The gift part of the customer's ticket. It loads on its own and shows nothing when it cannot,
 * so the ticket itself never depends on it.
 */
export function TicketGift({ token, status, collected }: { token: string; status: string; collected: boolean }) {
  const [view, setView] = useState<GiftView | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/orders/${token}/gift`, { cache: 'no-store' })
      if (response.ok) setView((await response.json()) as GiftView)
    } catch {
      // No connection: the ticket still works without this part.
    }
  }, [token])

  // Again when the order is paid, handed over or cancelled: that is when the gift changes.
  useEffect(() => {
    load()
  }, [load, status, collected])

  // A gift earned at another business goes on this order, so its cashier sees it.
  useEffect(() => {
    if (status !== 'PLACED') return
    const claims = heldGifts()
    if (claims.length === 0) return
    fetch(`/api/orders/${token}/gift-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ claims }),
    })
      .then((response) => response.json())
      .then((body: { linked?: boolean }) => {
        if (body.linked) load()
      })
      .catch(() => {})
  }, [token, status, load])

  const claim = view?.claim ?? null
  useEffect(() => {
    if (!claim) return
    holdGift(claim.token)
    if (canvasRef.current) QRCode.toCanvas(canvasRef.current, claim.code, { width: 200, errorCorrectionLevel: 'M' }).catch(() => {})
  }, [claim])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (sending) return
    setSending(true)
    setError(null)
    try {
      const response = await fetch(`/api/orders/${token}/gift`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone }),
      })
      const body = await response.json()
      if (response.ok) setView(body as GiftView)
      else if (body.error === 'phone') setError('رقم الموبايل مش صحيح · Check the phone number')
      else if (body.error === 'name') setError('اكتب اسمك · Enter your name')
      else setError('ماقدرناش نحفظ البيانات، حاول تاني · Could not save. Try again.')
    } catch {
      setError('لا يوجد إنترنت، حاول تاني · No connection. Try again.')
    } finally {
      setSending(false)
    }
  }

  if (!view) return null
  const { state, incoming } = view
  if (state === 'none' && !incoming) return null

  const fieldClass = 'mt-1 min-h-12 w-full rounded-xl border border-line bg-surface px-3 text-base text-ink'
  return (
    <div dir="rtl" className="mb-4 space-y-4">
      {incoming && (
        <section aria-label="Your gift on this order" className="rounded-2xl border-2 border-accent bg-surface p-4">
          <p className="text-lg font-bold">
            {incoming.used ? 'هديتك اتسجلت على الطلب ده ✓' : `هديتك على الطلب ده: ${incoming.gift}`}
          </p>
          {!incoming.used && incoming.needs && !incoming.conditionMet && <p className="mt-1 text-base">{incoming.needs}. الطلب ده مافيهوش الصنف ده.</p>}
          {!incoming.used && incoming.conditionMet && <p className="mt-1 text-base">الكاشير هيشوفها لما تدفع.</p>}
        </section>
      )}

      {state === 'later' && (
        <p className="rounded-2xl border border-line bg-surface p-4 text-base font-semibold">
          🎁 طلبك كسب هدية من المحلات التانية! خلي الصفحة دي مفتوحة، وهتظهر لك بعد ما تستلم.
        </p>
      )}

      {state === 'ready' && (
        <section aria-label="Get your gift" className="rounded-2xl border-2 border-accent bg-surface p-4">
          <h2 className="text-2xl font-bold">🎁 خد هديتك</h2>
          <p className="mb-3 mt-1 text-base">اكتب اسمك ورقمك، وخد هدية من كل محل تاني.</p>
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-base font-semibold">
              الاسم · Name
              <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="name" className={fieldClass} />
            </label>
            <label className="block text-base font-semibold">
              رقم الموبايل · Phone
              <input value={phone} onChange={(e) => setPhone(e.target.value)} required maxLength={40} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className={`${fieldClass} text-right`} />
            </label>
            {error && <p role="alert" className="rounded-xl bg-red-100 p-3 text-base text-red-900 dark:bg-red-950 dark:text-red-100">{error}</p>}
            <button type="submit" disabled={sending} className="min-h-12 w-full rounded-xl bg-accent px-4 text-lg font-bold text-accent-fg disabled:opacity-50">
              {sending ? 'لحظة…' : 'خد الهدية · Get my gift'}
            </button>
            <p className="text-sm text-ink-soft">المحلات التلاتة بتستخدم اسمك ورقمك عشان الهدية بس.</p>
          </form>
        </section>
      )}

      {claim && (
        <section aria-label="Your gifts" className="rounded-2xl border-2 border-accent bg-surface p-4">
          <h2 className="text-2xl font-bold">🎁 هداياك</h2>
          <ul className="my-3 space-y-2">
            {claim.gifts.map((gift) => (
              <li key={gift.slug} className={`rounded-xl border border-line p-3 ${gift.used ? 'opacity-60' : ''}`}>
                <p className="text-base font-semibold text-ink-soft" dir="auto">{gift.businessName}</p>
                <p className="text-lg font-bold">{gift.used ? 'استلمتها ✓' : gift.gift}</p>
                {!gift.used && gift.needs && <p className="text-base">{gift.needs}</p>}
              </li>
            ))}
          </ul>
          <div className="rounded-xl bg-white p-3 text-center text-black">
            <p className="mb-2 text-base font-semibold">وري الكود ده للكاشير في المحل التاني</p>
            <canvas ref={canvasRef} width={200} height={200} className="mx-auto" />
            <p dir="ltr" className="mt-1 font-mono text-4xl font-black tracking-wider">{claim.code}</p>
          </div>
        </section>
      )}
    </div>
  )
}
