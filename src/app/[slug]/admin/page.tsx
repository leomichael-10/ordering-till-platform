import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { requireOwner, TenantMismatchError } from '../../../lib/auth'
import { SESSION_COOKIE_NAME } from '../../../lib/session'

export default async function AdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  try {
    const owner = await requireOwner(cookieValue, slug)
    return (
      <p>
        Signed in as {owner.displayName} ({owner.role})
      </p>
    )
  } catch (error) {
    if (error instanceof TenantMismatchError) {
      notFound()
    }
    redirect(`/${slug}/staff`)
  }
}
