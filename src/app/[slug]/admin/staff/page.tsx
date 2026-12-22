import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { MustChangePasswordError, requireOwner, TenantMismatchError } from '../../../../lib/auth'
import { SESSION_COOKIE_NAME } from '../../../../lib/session'
import { AdminShell } from '../AdminShell'
import { StaffClient } from './StaffClient'

export default async function AdminStaffPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  let owner
  try {
    owner = await requireOwner(cookieValue, slug)
  } catch (error) {
    if (error instanceof TenantMismatchError) {
      notFound()
    }
    if (error instanceof MustChangePasswordError) {
      redirect(`/${slug}/change-password`)
    }
    redirect(`/${slug}/staff`)
  }

  return (
    <AdminShell slug={slug} displayName={owner.displayName} active="staff">
      <StaffClient slug={slug} />
    </AdminShell>
  )
}
