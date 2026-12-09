import { notFound } from 'next/navigation'
import { prisma } from '../../../lib/prisma'
import { TicketPageClient } from './TicketPageClient'

export default async function TicketPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const order = await prisma.order.findUnique({ where: { token }, select: { id: true } })
  if (!order) {
    notFound()
  }

  return <TicketPageClient token={token} />
}
