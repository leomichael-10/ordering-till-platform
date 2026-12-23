'use client'

import { useEffect, useState } from 'react'
import { useAdminError } from '../AdminShell'

const ROLE_LABEL: Record<'OWNER' | 'CASHIER' | 'WAITER', string> = {
  OWNER: 'an owner',
  CASHIER: 'a cashier',
  WAITER: 'a waiter',
}

type StaffUser = {
  id: string
  username: string
  displayName: string
  role: 'OWNER' | 'CASHIER' | 'WAITER'
  active: boolean
  lastLoginAt: string | null
}

export function StaffClient({ slug }: { slug: string }) {
  const setError = useAdminError()
  const [users, setUsers] = useState<StaffUser[]>([])
  const [loading, setLoading] = useState(true)
  const [newUsername, setNewUsername] = useState('')
  const [newDisplayName, setNewDisplayName] = useState('')
  const [newRole, setNewRole] = useState<'OWNER' | 'CASHIER' | 'WAITER'>('CASHIER')
  const [newPassword, setNewPassword] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    const response = await fetch(`/api/admin/staff?slug=${encodeURIComponent(slug)}`)
    if (response.ok) {
      setUsers(await response.json())
    } else {
      setError('Could not load the staff list.')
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
    const response = await fetch('/api/admin/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, username: newUsername, displayName: newDisplayName, role: newRole, password: newPassword }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not add the user.')
      return
    }
    setNewUsername('')
    setNewDisplayName('')
    setNewRole('CASHIER')
    setNewPassword('')
    await load()
  }

  async function handleToggleActive(user: StaffUser) {
    setError(null)
    const response = await fetch(`/api/admin/staff/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, active: !user.active }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not update the user.')
      return
    }
    await load()
  }

  async function handleChangeRole(user: StaffUser, role: StaffUser['role']) {
    if (role === user.role) return
    setError(null)
    setNotice(null)
    const response = await fetch(`/api/admin/staff/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, role }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not change the role.')
      await load()
      return
    }
    setNotice(`${user.displayName} is now ${ROLE_LABEL[role]}. They see their new screen after they sign in again.`)
    await load()
  }

  async function handleResetPassword(user: StaffUser) {
    const password = window.prompt(`New starting password for ${user.displayName} (min 8 characters):`)
    if (!password) return
    setError(null)
    const response = await fetch(`/api/admin/staff/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, password }),
    })
    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      setError(body.error ?? 'Could not reset the password.')
    }
  }

  return (
    <div className="max-w-2xl">
      <h1 className="mb-4 text-xl font-semibold">Staff</h1>
      {notice && (
        <p role="status" className="mb-4 rounded bg-green-50 p-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-300">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-black/60 dark:text-white/60">Loading…</p>
      ) : (
        <ul className="mb-6 space-y-2">
          {users.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center gap-3 rounded border border-black/10 p-3 dark:border-white/10">
              <div className="min-w-0 flex-1">
                <p>
                  <span dir="auto">{user.displayName}</span> <span className="text-sm text-black/60 dark:text-white/60">@{user.username}</span>
                </p>
                <p className="text-xs text-black/50 dark:text-white/50">
                  {user.role} · {user.active ? 'active' : 'deactivated'}
                  {user.lastLoginAt ? ` · last login ${new Date(user.lastLoginAt).toLocaleString()}` : ''}
                </p>
              </div>
              <select
                aria-label={`Role for ${user.displayName}`}
                value={user.role}
                onChange={(e) => handleChangeRole(user, e.target.value as StaffUser['role'])}
                className="rounded border border-black/20 bg-transparent px-2 py-1 text-sm dark:border-white/20"
              >
                <option value="OWNER">Owner</option>
                <option value="CASHIER">Cashier</option>
                <option value="WAITER">Waiter</option>
              </select>
              <button onClick={() => handleResetPassword(user)} className="text-sm">
                Reset password
              </button>
              <button onClick={() => handleToggleActive(user)} className="text-sm text-red-700 dark:text-red-400">
                {user.active ? 'Deactivate' : 'Reactivate'}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
        <input
          placeholder="Username"
          required
          value={newUsername}
          onChange={(e) => setNewUsername(e.target.value)}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <input
          placeholder="Display name"
          required
          value={newDisplayName}
          onChange={(e) => setNewDisplayName(e.target.value)}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <select
          value={newRole}
          onChange={(e) => setNewRole(e.target.value as 'OWNER' | 'CASHIER' | 'WAITER')}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        >
          <option value="WAITER">Waiter</option>
          <option value="CASHIER">Cashier</option>
          <option value="OWNER">Owner (setup)</option>
        </select>
        <input
          placeholder="Starting password"
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
        />
        <button type="submit" className="rounded bg-foreground px-4 py-1.5 text-sm text-background">
          Add staff
        </button>
      </form>
    </div>
  )
}
