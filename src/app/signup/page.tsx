'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AuthCard, authButtonClass, authErrorClass, authFieldClass, authLabelClass } from '../../components/auth/AuthCard'
import { slugify } from '../../lib/slugify'
import { MIN_PASSWORD_LENGTH, needsEnglishLink, nextSlugState, passwordProblem, signupErrorMessage, siteAddressPrefix } from '../../lib/signupForm'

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
  const [sitePrefix, setSitePrefix] = useState(() => siteAddressPrefix(process.env.NEXT_PUBLIC_BASE_URL ?? ''))

  useEffect(() => {
    setSitePrefix(siteAddressPrefix(window.location.origin))
  }, [])

  // The link follows the name until the owner edits it; clearing the name clears the link (E5).
  function changeBusinessName(name: string) {
    setBusinessName(name)
    const next = nextSlugState(name, { slug, touched: slugTouched })
    setSlug(next.slug)
    setSlugTouched(next.touched)
  }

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
    const problem = passwordProblem(password)
    if (problem) {
      setError(problem)
      return
    }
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

      const body = (await response.json().catch(() => null)) as { error?: string } | null
      if (response.status === 409) setSlugStatus('taken')
      setError(signupErrorMessage(response.status, body))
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
            onChange={(e) => changeBusinessName(e.target.value)}
            required
            className={authFieldClass}
          />
        </label>
        <label className={authLabelClass}>
          Web address
          <div className="mt-1 flex items-center gap-1 text-sm text-black/60 dark:text-white/60">
            <span data-testid="site-prefix">{sitePrefix}</span>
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
            {slugStatus === 'taken' && <span className="text-red-700 dark:text-red-400">That link is taken</span>}
          </p>
          {needsEnglishLink(businessName, slug) && (
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
              Your name has no English letters. Type a link in English letters or numbers, like my-cafe.
            </p>
          )}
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
            aria-describedby="password-rules"
            className={authFieldClass}
          />
          <span id="password-rules" className="mt-1 block text-xs text-black/60 dark:text-white/60">
            At least {MIN_PASSWORD_LENGTH} characters. Keep it safe: there is no reset by email yet, so a locked-out owner must contact support.
          </span>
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
