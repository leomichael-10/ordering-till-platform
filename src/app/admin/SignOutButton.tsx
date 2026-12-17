'use client'

export function SignOutButton() {
  return (
    <button
      type="button"
      className="text-sm underline"
      onClick={async () => {
        await fetch('/api/platform-admin/session', { method: 'DELETE' })
        window.location.href = '/admin/sign-in'
      }}
    >
      Sign out
    </button>
  )
}
