'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { homePathFor } from '../../../lib/roles'
import type { StaffRole } from '../../../lib/session'
import { AuthCard, authButtonClass, authErrorClass, authFieldClass, authLabelClass } from '../../../components/auth/AuthCard'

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

    try {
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
    } catch {
      setError('No connection. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <AuthCard title="Change your password">
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className={authLabelClass}>
          Current password
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
            className={authFieldClass}
          />
        </label>
        <label className={authLabelClass}>
          New password
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
            className={authFieldClass}
          />
        </label>
        {error && (
          <p role="alert" className={authErrorClass}>
            {error}
          </p>
        )}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          Change password
        </button>
      </form>
    </AuthCard>
  )
}
