'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/** Lets staff type their business's slug instead of having to know and type the full URL. */
export function StaffSignInBox() {
  const router = useRouter()
  const [slug, setSlug] = useState('')

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = slug.trim().toLowerCase()
    if (!trimmed) return
    router.push(`/${trimmed}/staff`)
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-2 text-sm">
      <span className="text-black/60 dark:text-white/60">Staff sign in:</span>
      <input
        value={slug}
        onChange={(e) => setSlug(e.target.value)}
        placeholder="your-business-slug"
        aria-label="Business slug"
        className="rounded border border-black/20 bg-transparent px-2 py-1 dark:border-white/20"
      />
      <button type="submit" className="rounded border border-black/20 px-2 py-1 dark:border-white/20">
        Go
      </button>
    </form>
  )
}
