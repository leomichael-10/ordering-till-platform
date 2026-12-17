'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function AdminSignInPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    const response = await fetch('/api/platform-admin/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
    if (response.ok) {
      router.push('/admin')
      router.refresh()
      return
    }
    setError(response.status === 429 ? 'Too many tries. Wait a minute.' : 'Invalid username or password')
    setSubmitting(false)
  }

  return (
    <form onSubmit={handleSubmit} className="mx-auto mt-16 max-w-sm space-y-3 p-4">
      <h1 className="text-xl font-semibold">Admin sign in</h1>
      <p className="text-sm text-black/60 dark:text-white/60">See how every business is doing, in one place.</p>
      <label className="block">
        <span className="text-sm">Username</span>
        <input value={username} onChange={(e) => setUsername(e.target.value)} required className="mt-1 w-full rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent" />
      </label>
      <label className="block">
        <span className="text-sm">Password</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required className="mt-1 w-full rounded border border-black/20 px-3 py-2 dark:border-white/20 dark:bg-transparent" />
      </label>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <button type="submit" disabled={submitting} className="w-full rounded bg-black px-4 py-2 font-semibold text-white dark:bg-white dark:text-black">
        Sign in
      </button>
    </form>
  )
}
