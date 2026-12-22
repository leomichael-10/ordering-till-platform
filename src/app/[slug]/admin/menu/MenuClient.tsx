'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'
import { centsToEgp, egpToCents } from '../../../../lib/money'

type MenuItem = {
  id: string
  name: string
  category: string | null
  priceCents: number
  available: boolean
  sortOrder: number
}

export function MenuClient({ slug }: { slug: string }) {
  const setError = useAdminError()
  const [items, setItems] = useState<MenuItem[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [newPriceEgp, setNewPriceEgp] = useState('')

  async function load() {
    setLoading(true)
    const response = await fetch(`/api/admin/menu?slug=${encodeURIComponent(slug)}`)
    if (response.ok) {
      setItems(await response.json())
    } else {
      setError('Could not load the menu.')
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load() only needs to run once, on mount
  }, [])

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const response = await fetch('/api/admin/menu', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug,
        name: newName,
        category: newCategory || null,
        priceCents: egpToCents(Number(newPriceEgp)),
      }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not add the item.')
      return
    }
    setNewName('')
    setNewCategory('')
    setNewPriceEgp('')
    await load()
  }

  async function patchItem(id: string, data: Partial<Pick<MenuItem, 'name' | 'category' | 'priceCents' | 'available' | 'sortOrder'>>) {
    const response = await fetch(`/api/admin/menu/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, ...data }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not update the item.')
    }
    return response.ok
  }

  async function handleUpdate(id: string, data: Partial<Pick<MenuItem, 'name' | 'category' | 'priceCents' | 'available'>>) {
    setError(null)
    await patchItem(id, data)
    await load()
  }

  async function moveItem(index: number, direction: -1 | 1) {
    const otherIndex = index + direction
    if (otherIndex < 0 || otherIndex >= items.length) return
    setError(null)
    const a = items[index]
    const b = items[otherIndex]
    await Promise.all([patchItem(a.id, { sortOrder: b.sortOrder }), patchItem(b.id, { sortOrder: a.sortOrder })])
    await load()
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Delete this item?')) return
    setError(null)
    const response = await fetch(`/api/admin/menu/${id}?slug=${encodeURIComponent(slug)}`, { method: 'DELETE' })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not delete the item.')
      return
    }
    await load()
  }

  return (
    <div className="max-w-2xl">
      <h1 className="mb-4 text-xl font-semibold">Menu</h1>

      {loading ? (
        <p className="text-sm text-black/60 dark:text-white/60">Loading…</p>
      ) : items.length === 0 ? (
        <p className="mb-4 text-sm text-black/60 dark:text-white/60">No drinks yet — add the first one below.</p>
      ) : (
        <ul className="mb-6 space-y-2">
          {items.map((item, index) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 rounded border border-black/10 p-3 dark:border-white/10">
              <div className="flex flex-col">
                <button
                  type="button"
                  onClick={() => moveItem(index, -1)}
                  disabled={index === 0}
                  aria-label="Move up"
                  className="leading-none disabled:opacity-30"
                >
                  ▲
                </button>
                <button
                  type="button"
                  onClick={() => moveItem(index, 1)}
                  disabled={index === items.length - 1}
                  aria-label="Move down"
                  className="leading-none disabled:opacity-30"
                >
                  ▼
                </button>
              </div>
              <input
                key={`name-${item.id}-${item.name}`}
                className="min-w-0 flex-1 bg-transparent"
                defaultValue={item.name}
                onBlur={(e) => {
                  const value = e.target.value.trim()
                  if (value === '') {
                    e.target.value = item.name
                    return
                  }
                  if (value !== item.name) handleUpdate(item.id, { name: value })
                }}
              />
              <input
                key={`category-${item.id}-${item.category}`}
                placeholder="Category"
                className="w-32 bg-transparent"
                defaultValue={item.category ?? ''}
                onBlur={(e) => {
                  const value = e.target.value.trim()
                  const next = value === '' ? null : value
                  if (next !== item.category) handleUpdate(item.id, { category: next })
                }}
              />
              <input
                key={`price-${item.id}-${item.priceCents}`}
                type="number"
                step="0.01"
                min="0"
                title="Price in EGP"
                className="w-20 bg-transparent"
                defaultValue={centsToEgp(item.priceCents)}
                onBlur={(e) => {
                  const raw = e.target.value.trim()
                  const egp = Number(raw)
                  if (raw === '' || !Number.isFinite(egp) || egp < 0) {
                    e.target.value = String(centsToEgp(item.priceCents))
                    return
                  }
                  const cents = egpToCents(egp)
                  if (cents !== item.priceCents) handleUpdate(item.id, { priceCents: cents })
                }}
              />
              <label className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={item.available}
                  onChange={(e) => handleUpdate(item.id, { available: e.target.checked })}
                />
                Available
              </label>
              <button onClick={() => handleDelete(item.id)} className="text-sm text-red-700 dark:text-red-400">
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
        <input
          placeholder="Name"
          required
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <input
          placeholder="Category (optional)"
          value={newCategory}
          onChange={(e) => setNewCategory(e.target.value)}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <input
          placeholder="Price (EGP)"
          type="number"
          step="0.01"
          min="0"
          required
          value={newPriceEgp}
          onChange={(e) => setNewPriceEgp(e.target.value)}
          className="w-28 rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <button type="submit" className="rounded bg-foreground px-4 py-1.5 text-sm text-background">
          Add drink
        </button>
      </form>
    </div>
  )
}
