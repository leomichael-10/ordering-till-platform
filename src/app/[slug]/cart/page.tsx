import { notFound } from 'next/navigation'
import { prisma } from '../../../lib/prisma'
import { CartPageClient } from './CartPageClient'

export default async function CartPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    notFound()
  }

  return <CartPageClient slug={slug} />
}
