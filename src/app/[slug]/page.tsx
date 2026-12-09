import { notFound } from 'next/navigation'
import { prisma } from '../../lib/prisma'
import { MenuPageClient } from './MenuPageClient'

export default async function CustomerMenuPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    notFound()
  }

  return <MenuPageClient slug={slug} />
}
