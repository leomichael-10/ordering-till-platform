'use client'

import { useEffect } from 'react'
import { useParams } from 'next/navigation'
import { lastScreenKey, openPathFor, rememberedScreen } from '../../../lib/businessApp'
import type { StaffRole } from '../../../lib/session'

/**
 * The installed app's start page. It is a plain page, not a server redirect, so the service
 * worker can keep it and the app still opens with no connection. It always leaves with a full
 * page load, which also keeps the screen it opens for offline use.
 */
export default function OpenAppPage() {
  const { slug } = useParams<{ slug: string }>()

  useEffect(() => {
    let cancelled = false
    let last: string | null = null
    try {
      last = window.localStorage.getItem(lastScreenKey(slug))
    } catch {
      // Storage is blocked: open the role's home instead.
    }
    const go = (path: string) => {
      if (!cancelled) window.location.replace(path)
    }
    fetch(`/api/b/${encodeURIComponent(slug)}/home`, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
      .then(async (response) => {
        if (!response.ok) throw new Error()
        const { state, role } = (await response.json()) as { state: string; role?: StaffRole }
        if (state === 'signed-in' && role) go(openPathFor(slug, role, last))
        else go(`/${slug}/${state === 'change-password' ? 'change-password' : 'staff'}`)
      })
      .catch(() => go(rememberedScreen(slug, last) ?? `/${slug}/staff`))
    return () => {
      cancelled = true
    }
  }, [slug])

  return (
    <main className="flex min-h-screen items-center justify-center p-4 text-lg">
      <p role="status">جاري الفتح… · Opening…</p>
    </main>
  )
}
