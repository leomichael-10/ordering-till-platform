import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { MustChangePasswordError, requireOwner, TenantMismatchError } from '../../../../lib/auth'
import { prisma } from '../../../../lib/prisma'
import { SESSION_COOKIE_NAME } from '../../../../lib/session'
import { AdminShell } from '../AdminShell'
import { ReportClient } from './ReportClient'

export default async function AdminReportPage({ params }: { params: Promise<{ slug: string }> }) {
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

  const account = await prisma.account.findUniqueOrThrow({ where: { id: owner.accountId } })

  return (
    <AdminShell slug={slug} displayName={owner.displayName} active="report">
      <ReportClient slug={slug} currency={account.currency} />
    </AdminShell>
  )
}
