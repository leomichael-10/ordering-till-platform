'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'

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
  const [newPriceCents, setNewPriceCents] = useState('')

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
        priceCents: Number(newPriceCents),
      }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not add the item.')
      return
    }
    setNewName('')
    setNewCategory('')
    setNewPriceCents('')
    await load()
  }

  async function handleUpdate(id: string, data: Partial<Pick<MenuItem, 'name' | 'priceCents' | 'available'>>) {
    setError(null)
    const response = await fetch(`/api/admin/menu/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, ...data }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not update the item.')
      await load()
      return
    }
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
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 rounded border border-black/10 p-3 dark:border-white/10">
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
                key={`price-${item.id}-${item.priceCents}`}
                type="number"
                className="w-24 bg-transparent"
                defaultValue={item.priceCents}
                onBlur={(e) => {
                  const raw = e.target.value.trim()
                  const value = Number(raw)
                  if (raw === '' || !Number.isInteger(value) || value < 0) {
                    e.target.value = String(item.priceCents)
                    return
                  }
                  if (value !== item.priceCents) handleUpdate(item.id, { priceCents: value })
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
          placeholder="Price in piastres"
          type="number"
          required
          value={newPriceCents}
          onChange={(e) => setNewPriceCents(e.target.value)}
          className="w-36 rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <button type="submit" className="rounded bg-foreground px-4 py-1.5 text-sm text-background">
          Add drink
        </button>
      </form>
    </div>
  )
}
