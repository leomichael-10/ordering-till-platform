'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AuthCard, authButtonClass, authErrorClass, authFieldClass, authLabelClass } from '../../components/auth/AuthCard'
import { slugify } from '../../lib/slugify'

type SlugStatus = 'idle' | 'checking' | 'available' | 'taken' | 'invalid'

export default function SignupPage() {
  const router = useRouter()
  const [businessName, setBusinessName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [slugStatus, setSlugStatus] = useState<SlugStatus>('idle')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Auto-fill the slug from the business name until the owner edits it directly. A name with
  // no latin letters or digits (e.g. written only in Arabic) slugifies to '', so it is left
  // for the owner to type by hand instead of silently filling in something unusable.
  useEffect(() => {
    if (slugTouched) return
    const generated = slugify(businessName)
    if (generated) setSlug(generated)
  }, [businessName, slugTouched])

  const checkId = useRef(0)
  useEffect(() => {
    if (!slug) {
      setSlugStatus('idle')
      return
    }
    const id = ++checkId.current
    setSlugStatus('checking')
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/signup/check-slug?slug=${encodeURIComponent(slug)}`)
        if (id !== checkId.current) return
        if (!response.ok) {
          setSlugStatus('idle')
          return
        }
        const { available } = (await response.json()) as { available: boolean }
        setSlugStatus(available ? 'available' : 'taken')
      } catch {
        if (id === checkId.current) setSlugStatus('idle')
      }
    }, 400)
    return () => clearTimeout(timer)
  }, [slug])

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)

    try {
      const response = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: businessName.trim(),
          slug,
          username: username.trim(),
          password,
          inviteCode,
        }),
      })

      if (response.status === 200) {
        router.push(`/${slug}/admin`)
        return
      }

      if (response.status === 409) {
        setError('That business name is taken.')
      } else if (response.status === 401) {
        setError('Invalid invite code.')
      } else if (response.status === 429) {
        setError('Too many attempts. Please wait a bit and try again.')
      } else {
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        setError(body?.error ?? 'Could not create your account.')
      }
    } catch {
      setError('No connection. Nothing was created. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthCard title="Create your business">
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className={authLabelClass}>
          Business name
          <input
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            required
            className={authFieldClass}
          />
        </label>
        <label className={authLabelClass}>
          Web address
          <div className="mt-1 flex items-center gap-1 text-sm text-black/60 dark:text-white/60">
            <span>yourapp.com/</span>
            <input
              value={slug}
              onChange={(e) => {
                setSlugTouched(true)
                setSlug(slugify(e.target.value))
              }}
              required
              className="flex-1 rounded border border-black/20 bg-transparent px-2 py-1 text-black dark:border-white/20 dark:text-white"
            />
          </div>
          <p className="mt-1 text-xs">
            {slugStatus === 'checking' && <span className="text-black/50 dark:text-white/50">Checking…</span>}
            {slugStatus === 'available' && <span className="text-green-700 dark:text-green-400">Available</span>}
            {slugStatus === 'taken' && <span className="text-red-700 dark:text-red-400">Already taken</span>}
          </p>
        </label>
        <label className={authLabelClass}>
          Owner username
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
        <label className={authLabelClass}>
          Invite code
          <input value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} required className={authFieldClass} />
        </label>
        {error && (
          <p role="alert" className={authErrorClass}>
            {error}
          </p>
        )}
        <button type="submit" disabled={submitting} className={authButtonClass}>
          Create business
        </button>
      </form>
    </AuthCard>
  )
}
