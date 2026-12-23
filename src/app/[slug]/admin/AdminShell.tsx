'use client'

import Link from 'next/link'
import { createContext, useContext, useState } from 'react'
import { SignOutButton } from '../../../components/staff/SignOutButton'
import { SessionExpiryGuard } from '../../../components/staff/SessionExpiryGuard'

const TABS = [
  { href: 'menu', label: 'Menu' },
  { href: 'staff', label: 'Staff' },
  { href: 'events', label: 'Events' },
  { href: 'report', label: 'Report' },
  { href: 'settings', label: 'Settings' },
] as const

const AdminErrorContext = createContext<(message: string | null) => void>(() => {})

export function useAdminError() {
  return useContext(AdminErrorContext)
}

export function AdminShell({
  slug,
  displayName,
  active,
  children,
}: {
  slug: string
  displayName: string
  active: (typeof TABS)[number]['href']
  children: React.ReactNode
}) {
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <SessionExpiryGuard slug={slug} />
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-black/10 pb-4 dark:border-white/10">
        <div>
          <p className="text-sm text-black/60 dark:text-white/60">Signed in as <span dir="auto">{displayName}</span></p>
          <nav className="mt-2 flex gap-4">
            {TABS.map((tab) => (
              <Link
                key={tab.href}
                href={`/${slug}/admin/${tab.href}`}
                className={active === tab.href ? 'font-semibold underline' : 'text-black/60 dark:text-white/60'}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        </div>
        <SignOutButton slug={slug} className="text-sm text-black/60 underline dark:text-white/60" />
      </header>
      {error ? (
        <p className="mb-4 rounded bg-red-100 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>
      ) : null}
      <AdminErrorContext.Provider value={setError}>{children}</AdminErrorContext.Provider>
    </div>
  )
}
