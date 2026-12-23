import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { ForbiddenRoleError, MustChangePasswordError, requireRole, TenantMismatchError } from '../../../lib/auth'
import { prisma } from '../../../lib/prisma'
import { SESSION_COOKIE_NAME } from '../../../lib/session'
import { WaiterClient } from './WaiterClient'

export default async function WaiterPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const cookieValue = (await cookies()).get(SESSION_COOKIE_NAME)?.value

  let staff
  try {
    staff = await requireRole(cookieValue, slug, ['OWNER', 'WAITER'] as const)
  } catch (error) {
    if (error instanceof TenantMismatchError) notFound()
    if (error instanceof MustChangePasswordError) redirect(`/${slug}/change-password`)
    // See till/page.tsx: a stale cookie's role can disagree with the fresh database role.
    // Refresh the cookie first instead of cross-redirecting straight to /till, which
    // middleware would bounce right back on the same stale cookie (an infinite loop).
    if (error instanceof ForbiddenRoleError) redirect(`/api/session/refresh?slug=${slug}`)
    redirect(`/${slug}/staff`)
  }

  const account = await prisma.account.findUniqueOrThrow({ where: { id: staff.accountId } })
  return (
    <WaiterClient
      slug={slug}
      userId={staff.userId}
      displayName={staff.displayName}
      businessName={account.name}
      currency={account.currency}
      canGift={staff.role === 'OWNER'}
      immediatePay={staff.role !== 'WAITER'}
    />
  )
}
