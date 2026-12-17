import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { ForbiddenRoleError, requireRole, TenantMismatchError } from '../../../lib/auth'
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
    if (error instanceof ForbiddenRoleError) redirect(`/${slug}/till`)
    redirect(`/${slug}/staff`)
  }

  const account = await prisma.account.findUniqueOrThrow({ where: { id: staff.accountId } })
  return <WaiterClient slug={slug} displayName={staff.displayName} businessName={account.name} currency={account.currency} />
}
