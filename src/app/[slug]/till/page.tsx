import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { ForbiddenRoleError, MustChangePasswordError, requireRole, TenantMismatchError, TILL_ROLES } from '../../../lib/auth'
import { prisma } from '../../../lib/prisma'
import { SESSION_COOKIE_NAME } from '../../../lib/session'
import { TillClient } from './TillClient'

export default async function TillPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  let staff
  try {
    staff = await requireRole(cookieValue, slug, TILL_ROLES)
  } catch (error) {
    if (error instanceof TenantMismatchError) notFound()
    if (error instanceof MustChangePasswordError) redirect(`/${slug}/change-password`)
    // The signed-in cookie's role may be stale (middleware gates on it too): go through
    // /api/session/refresh to reissue it from the database instead of bouncing straight to
    // /waiter, which middleware would just bounce right back on the same stale cookie.
    if (error instanceof ForbiddenRoleError) redirect(`/api/session/refresh?slug=${slug}`)
    redirect(`/${slug}/staff`)
  }

  const account = await prisma.account.findUniqueOrThrow({ where: { id: staff.accountId } })
  return (
    <TillClient
      slug={slug}
      userId={staff.userId}
      displayName={staff.displayName}
      businessName={account.name}
      currency={account.currency}
      role={staff.role}
    />
  )
}
