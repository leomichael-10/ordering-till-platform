'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'

type Account = {
  name: string
  currency: string
  staffDiscountPct: number
  codePrefix: string
}

export function SettingsClient({ slug }: { slug: string }) {
  const setError = useAdminError()
  const [account, setAccount] = useState<Account | null>(null)
  const [saved, setSaved] = useState(false)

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
        <button type="submit" className="rounded bg-foreground px-4 py-1.5 text-sm text-background">
          Save
        </button>
        {saved ? <span className="ml-3 text-sm text-green-700 dark:text-green-400">Saved</span> : null}
      </form>
    </div>
  )
}
