'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { homePathFor } from '../../../lib/roles'
import { safeNextPath } from '../../../lib/sessionExpiry'
import type { StaffRole } from '../../../lib/session'
import { InstallApp } from '../../../components/app/InstallApp'
import { AuthCard, authButtonClass, authErrorClass, authFieldClass, authLabelClass } from '../../../components/auth/AuthCard'

export default function StaffSignInPage() {
  const { slug } = useParams<{ slug: string }>()
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)

    try {
      const response = await fetch(`/api/b/${slug}/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })

      if (response.status === 429) {
        setError('Too many attempts. Please wait a bit and try again.')
        setSubmitting(false)
        return
      }

      if (response.status !== 200) {
        setError('Invalid username or password')
        setSubmitting(false)
        return
      }

      const { role, mustChangePassword } = (await response.json()) as {
        role: StaffRole
        mustChangePassword: boolean
      }

      if (mustChangePassword) {
        router.push(`/${slug}/change-password`)
      } else {
        // C12: back to the screen the expired session was on, if it is in this business.
        router.push(safeNextPath(slug, new URLSearchParams(window.location.search).get('next')) ?? homePathFor(slug, role))
      }
    } catch {
      setError('No connection. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <AuthCard title={slug}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className={authLabelClass}>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} required className={authFieldClass} />
        </label>
        <label className={authLabelClass}>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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
          Sign in
        </button>
      </form>
      <InstallApp />
    </AuthCard>
  )
}
