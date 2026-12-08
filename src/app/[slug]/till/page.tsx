import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { requireStaff, TenantMismatchError } from '../../../lib/auth'
import { SESSION_COOKIE_NAME } from '../../../lib/session'

export default async function TillPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  try {
    const staff = await requireStaff(cookieValue, slug)
    return (
      <p>
        Signed in as {staff.displayName} ({staff.role})
      </p>
    )
  } catch (error) {
    if (error instanceof TenantMismatchError) {
      notFound()
    }
    redirect(`/${slug}/staff`)
  }
}
