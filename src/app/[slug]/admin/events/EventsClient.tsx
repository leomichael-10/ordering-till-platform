'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'

type EventRow = {
  id: string
  name: string
  orderingOpen: boolean
  staffDiscountPct: number
  isCurrent: boolean
  createdAt: string
}

export function EventsClient({ slug }: { slug: string }) {
  const setError = useAdminError()
  const [events, setEvents] = useState<EventRow[]>([])
  const [loading, setLoading] = useState(true)
  const [newName, setNewName] = useState('')

  async function load() {
    setLoading(true)
    const response = await fetch(`/api/admin/events?slug=${encodeURIComponent(slug)}`)
    if (response.ok) {
      setEvents(await response.json())
    } else {
      setError('Could not load events.')
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load() only needs to run once, on mount
  }, [])

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    const response = await fetch('/api/admin/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, name: newName }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not create the event.')
      return
    }
    setNewName('')
    await load()
  }

  async function handlePatch(id: string, data: Record<string, unknown>) {
    setError(null)
    const response = await fetch(`/api/admin/events/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, ...data }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not update the event.')
      return
    }
    await load()
  }

  return (
    <div className="max-w-2xl">
      <h1 className="mb-4 text-xl font-semibold">Events</h1>

      {loading ? (
        <p className="text-sm text-black/60 dark:text-white/60">Loading…</p>
      ) : (
        <ul className="mb-6 space-y-2">
          {events.map((event) => (
            <li key={event.id} className="flex flex-wrap items-center gap-3 rounded border border-black/10 p-3 dark:border-white/10">
              <div className="min-w-0 flex-1">
                <p>
                  <span dir="auto">{event.name}</span> {event.isCurrent ? <span className="text-xs font-semibold text-green-700 dark:text-green-400">CURRENT</span> : null}
                </p>
              </div>
              <label className="flex items-center gap-1 text-sm">
                <input
                  type="checkbox"
                  checked={event.orderingOpen}
                  onChange={(e) => handlePatch(event.id, { orderingOpen: e.target.checked })}
                />
                Ordering open
              </label>
              <label className="flex items-center gap-1 text-sm">
                Staff discount
                <input
                  key={`discount-${event.id}-${event.staffDiscountPct}`}
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={event.staffDiscountPct}
                  className="w-16 bg-transparent"
                  onBlur={(e) => {
                    const raw = e.target.value.trim()
                    const value = Number(raw)
                    if (raw === '' || !Number.isInteger(value) || value < 0 || value > 100) {
                      e.target.value = String(event.staffDiscountPct)
                      return
                    }
                    if (value !== event.staffDiscountPct) handlePatch(event.id, { staffDiscountPct: value })
                  }}
                />
                %
              </label>
              {!event.isCurrent ? (
                <button onClick={() => handlePatch(event.id, { isCurrent: true })} className="text-sm">
                  Make current
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3">
        <input
          placeholder="New event name"
          required
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <button type="submit" className="rounded bg-foreground px-4 py-1.5 text-sm text-background">
          New event
        </button>
      </form>
    </div>
  )
}
