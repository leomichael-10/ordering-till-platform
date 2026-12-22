export const authFieldClass =
  'mt-1 w-full rounded border border-black/20 bg-transparent px-3 py-2 text-sm dark:border-white/20'
export const authLabelClass = 'block text-sm font-medium text-black/80 dark:text-white/80'
export const authButtonClass =
  'mt-2 w-full rounded-full bg-foreground px-4 py-2.5 text-sm font-medium text-background transition-colors hover:bg-[#383838] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-[#ccc]'
export const authErrorClass = 'rounded bg-red-100 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200'

/** The shared card chrome for the signup, staff sign-in and change-password forms. */
export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-black/10 p-6 dark:border-white/10">
        <h1 className="mb-6 text-xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  )
}
