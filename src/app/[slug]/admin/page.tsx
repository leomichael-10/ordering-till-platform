import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { MustChangePasswordError, requireOwner, TenantMismatchError } from '../../../lib/auth'
import { SESSION_COOKIE_NAME } from '../../../lib/session'

export default async function AdminPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  try {
    await requireOwner(cookieValue, slug)
  } catch (error) {
    if (error instanceof TenantMismatchError) {
      notFound()
    }
    if (error instanceof MustChangePasswordError) {
      redirect(`/${slug}/change-password`)
    }
    redirect(`/${slug}/staff`)
  }

  redirect(`/${slug}/admin/menu`)
}
