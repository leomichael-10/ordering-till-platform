'use client'

export function SignOutButton({ slug, className }: { slug: string; className?: string }) {
  async function signOut() {
    try {
      await fetch('/api/session', { method: 'DELETE' })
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
