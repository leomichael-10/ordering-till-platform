import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const currentEvent = await prisma.event.findFirst({ where: { accountId: account.id, isCurrent: true } })

  const items = currentEvent
    ? await prisma.menuItem.findMany({
        where: { accountId: account.id, archived: false },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, name: true, category: true, priceCents: true, available: true },
      })
    : []

  return NextResponse.json({
    businessName: account.name,
    currency: account.currency,
    orderingOpen: currentEvent?.orderingOpen ?? false,
    // Kept by a device taking an order offline, so the order it eventually sends stays on
    // the event it was actually taken under, even if a different one is current by then (B5).
    eventId: currentEvent?.id ?? null,
    // So a counter order can be printed on the device before the server ever confirms it
    // (B8): the account's code prefix and the live staff-discount percentage, both needed to
    // build a locally correct ticket.
    codePrefix: account.codePrefix,
    staffDiscountPct: currentEvent?.staffDiscountPct ?? 0,
    items,
  })
}
