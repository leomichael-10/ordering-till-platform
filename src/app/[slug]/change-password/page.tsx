'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { homePathFor } from '../../../lib/roles'
import type { StaffRole } from '../../../lib/session'

export default function ChangePasswordPage() {
  const { slug } = useParams<{ slug: string }>()
  const router = useRouter()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)

    const response = await fetch('/api/me/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword, slug }),
    })

    if (response.status !== 200) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      setError(body?.error ?? 'Could not change password')
      setSubmitting(false)
      return
    }

    const { role } = (await response.json()) as { role: StaffRole }
    router.push(homePathFor(slug, role))
  }

  return (
    <form onSubmit={handleSubmit}>
      <h1>Change your password</h1>
      <label>
        Current password
        <input
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
        />
      </label>
      <label>
        New password
        <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={submitting}>
        Change password
      </button>
    </form>
  )
}
