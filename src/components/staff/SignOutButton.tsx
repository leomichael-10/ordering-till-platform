'use client'

import { clearCachedPages } from '../../lib/offline/serviceWorker'

export function SignOutButton({ slug, className }: { slug: string; className?: string }) {
  async function signOut() {
    try {
      await fetch('/api/session', { method: 'DELETE' })
      // Cached pages only — never the order queue, which must survive sign-out untouched.
      await clearCachedPages()
    } finally {
      window.location.href = `/${slug}/staff`
    }
  }

  return (
    <button type="button" onClick={signOut} className={className}>
      Sign out
    </button>
  )
}
