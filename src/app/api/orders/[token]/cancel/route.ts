import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'

const orderInclude = {
  account: { select: { name: true, currency: true, accentColor: true } },
  lines: { select: { nameSnapshot: true, unitPriceCents: true, qty: true, isGift: true }, orderBy: { id: 'asc' } },
} as const

function serialize(order: {
  token: string
  code: string
  status: string
  subtotalCents: number
  giftCents: number
  discountCents: number
  totalCents: number
  collectedAt: Date | null
  account: { name: string; currency: string; accentColor: string | null }
  lines: { nameSnapshot: string; unitPriceCents: number; qty: number; isGift: boolean }[]
}) {
  return {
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
    collectedAt: order.collectedAt,
  }
}

export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params

  const result = await prisma.order.updateMany({
    where: { token, status: 'PLACED' },
    data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } },
  })

  if (result.count === 0) {
    const existing = await prisma.order.findUnique({ where: { token }, include: orderInclude })
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    return NextResponse.json({ error: 'Order can no longer be cancelled', ...serialize(existing) }, { status: 409 })
  }

  const updated = await prisma.order.findUniqueOrThrow({ where: { token }, include: orderInclude })
  return NextResponse.json(serialize(updated))
}
