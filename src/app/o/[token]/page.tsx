import { notFound } from 'next/navigation'
import { prisma } from '../../../lib/prisma'
import { TicketPageClient } from './TicketPageClient'

export default async function TicketPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const order = await prisma.order.findUnique({
    where: { token },
    include: {
      account: { select: { name: true, currency: true, accentColor: true } },
      lines: { select: { nameSnapshot: true, unitPriceCents: true, qty: true, isGift: true }, orderBy: { id: 'asc' } },
    },
  })
  if (!order) {
    notFound()
  }

  const initialOrder = {
    token: order.token,
    code: order.code,
    status: order.status,
    businessName: order.account.name,
    currency: order.account.currency,
    accentColor: order.account.accentColor,
    lines: order.lines,
    subtotalCents: order.subtotalCents,
    giftCents: order.giftCents,
    discountCents: order.discountCents,
    totalCents: order.totalCents,
    collectedAt: order.collectedAt?.toISOString() ?? null,
  }

  return <TicketPageClient token={token} initialOrder={initialOrder} />
}
