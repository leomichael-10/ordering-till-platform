'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { homePathFor } from '../../../lib/roles'
import type { StaffRole } from '../../../lib/session'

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

    const response = await fetch(`/api/b/${slug}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })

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
      router.push(homePathFor(slug, role))
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <h1>{slug}</h1>
      <label>
        Username
        <input value={username} onChange={(e) => setUsername(e.target.value)} required />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={submitting}>
        Sign in
      </button>
    </form>
  )
}
