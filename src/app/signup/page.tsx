'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function SignupPage() {
  const router = useRouter()
  const [businessName, setBusinessName] = useState('')
  const [slug, setSlug] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)

    const response = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ businessName, slug, username, password, inviteCode }),
    })

    if (response.status === 200) {
      router.push(`/${slug}/admin`)
      return
    }

    if (response.status === 409) {
      setError('That business name is taken.')
    } else if (response.status === 401) {
      setError('Invalid invite code.')
    } else {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      setError(body?.error ?? 'Could not create your account.')
    }
    setSubmitting(false)
  }

  return (
    <form onSubmit={handleSubmit}>
      <h1>Create your business</h1>
      <label>
        Business name
        <input value={businessName} onChange={(e) => setBusinessName(e.target.value)} required />
      </label>
      <label>
        Slug
        <input value={slug} onChange={(e) => setSlug(e.target.value)} required />
      </label>
      <label>
        Owner username
        <input value={username} onChange={(e) => setUsername(e.target.value)} required />
      </label>
      <label>
        Password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </label>
      <label>
        Invite code
        <input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={submitting}>
        Create business
      </button>
    </form>
  )
}
