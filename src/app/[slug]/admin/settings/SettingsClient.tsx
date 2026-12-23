'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'
import { QrCode } from '../../../../components/QrCode'
import { accentVars } from '../../../../lib/accent'

type Account = {
  name: string
  currency: string
  staffDiscountPct: number
  codePrefix: string
  dayStartHour: number
  accentColor: string | null
}

export function SettingsClient({ slug }: { slug: string }) {
  const setError = useAdminError()
  const [account, setAccount] = useState<Account | null>(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const [customerUrl, setCustomerUrl] = useState('')

  useEffect(() => {
    setCustomerUrl(`${window.location.origin}/${slug}`)
  }, [slug])

  async function load() {
    const response = await fetch(`/api/admin/account?slug=${encodeURIComponent(slug)}`)
    if (response.ok) {
      setAccount(await response.json())
    } else {
      setError('Could not load account settings.')
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load() only needs to run once, on mount
  }, [])

  async function handleSave(event: React.FormEvent) {
    event.preventDefault()
    if (!account) return
    setError(null)
    setSaved(false)
    const response = await fetch('/api/admin/account', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, ...account }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not save settings.')
      return
    }
    setAccount(await response.json())
    setSaved(true)
  }

  if (!account) {
    return <p className="text-sm text-black/60 dark:text-white/60">Loading…</p>
  }

  return (
    <div className="max-w-md">
      <h1 className="mb-4 text-xl font-semibold">Settings</h1>

      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #customer-link-print, #customer-link-print * { visibility: visible !important; }
          #customer-link-print { position: absolute; left: 0; top: 0; }
        }
      `}</style>
      <section id="customer-link-print" className="mb-8 rounded border border-black/10 p-4 dark:border-white/10">
        <h2 className="mb-2 font-semibold">Customer ordering link</h2>
        <p className="mb-3 break-all text-sm text-black/70 dark:text-white/70">{customerUrl}</p>
        {customerUrl && (
          <div className="mb-3 inline-block rounded bg-white p-3">
            <QrCode value={customerUrl} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(customerUrl)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            }}
            className="rounded border border-black/20 px-3 py-1.5 text-sm dark:border-white/20"
          >
            {copied ? 'Copied!' : 'Copy link'}
          </button>
          <button type="button" onClick={() => window.print()} className="rounded border border-black/20 px-3 py-1.5 text-sm dark:border-white/20">
            Print
          </button>
        </div>
      </section>

      <form onSubmit={handleSave} className="space-y-4">
        <label className="block">
          <span className="block text-sm text-black/60 dark:text-white/60">Business name</span>
          <input
            value={account.name}
            onChange={(e) => setAccount({ ...account, name: e.target.value })}
            className="mt-1 w-full rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
          />
        </label>
        <label className="block">
          <span className="block text-sm text-black/60 dark:text-white/60">Currency</span>
          <input
            value={account.currency}
            onChange={(e) => setAccount({ ...account, currency: e.target.value })}
            className="mt-1 w-full rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
          />
        </label>
        <label className="block">
          <span className="block text-sm text-black/60 dark:text-white/60">Staff discount %</span>
          <input
            type="number"
            min={0}
            max={100}
            value={account.staffDiscountPct}
            onChange={(e) => setAccount({ ...account, staffDiscountPct: Number(e.target.value) })}
            className="mt-1 w-full rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
          />
        </label>
        <label className="block">
          <span className="block text-sm text-black/60 dark:text-white/60">Short code prefix</span>
          <input
            maxLength={2}
            value={account.codePrefix}
            onChange={(e) => setAccount({ ...account, codePrefix: e.target.value.toUpperCase() })}
            className="mt-1 w-20 rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
          />
        </label>
        <label className="block">
          <span className="block text-sm text-black/60 dark:text-white/60">The business day starts at (Cairo time)</span>
          <select
            value={account.dayStartHour}
            onChange={(e) => setAccount({ ...account, dayStartHour: Number(e.target.value) })}
            className="mt-1 w-28 rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
          >
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>{`${String(hour).padStart(2, '0')}:00`}</option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-black/50 dark:text-white/50">Orders after midnight count for the day before until this hour.</span>
        </label>
        <fieldset className="block">
          <legend className="block text-sm text-black/60 dark:text-white/60">Accent colour on the menu, cart and ticket</legend>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <input
              type="color"
              aria-label="Accent colour"
              value={account.accentColor ?? '#b45309'}
              onChange={(e) => setAccount({ ...account, accentColor: e.target.value })}
              className="h-12 w-16 cursor-pointer rounded border border-black/20 bg-transparent dark:border-white/20"
            />
            <span className="brand" style={accentVars(account.accentColor) as React.CSSProperties}>
              <span data-testid="accent-preview" className="inline-flex min-h-12 items-center rounded-xl bg-accent px-4 font-semibold text-accent-fg">
                Place order
              </span>
            </span>
            {account.accentColor ? (
              <button type="button" onClick={() => setAccount({ ...account, accentColor: null })} className="text-sm underline">
                Use the default colour
              </button>
            ) : null}
          </div>
          <span className="mt-1 block text-xs text-black/50 dark:text-white/50">Text on it is picked automatically so it is always easy to read.</span>
        </fieldset>
        <button type="submit" className="rounded bg-foreground px-4 py-1.5 text-sm text-background">
          Save
        </button>
        {saved ? <span className="ml-3 text-sm text-green-700 dark:text-green-400">Saved</span> : null}
      </form>
    </div>
  )
}
