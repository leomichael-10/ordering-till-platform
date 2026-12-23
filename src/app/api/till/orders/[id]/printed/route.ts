import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'

/**
 * Claims the right to print an order: a first print (paid, or a waiter's order on arrival) or
 * a reprint (reprintReason set, e.g. after a void). Only the first till to call this for a
 * given print job gets `print: true`, so two laptops with printing switched on never print the
 * same ticket twice.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown; claimKey?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff
  // A till retries a claim whose answer never arrived with the same key (C8): if that earlier
  // attempt already won, the retry wins too, so the ticket is never skipped.
  const claimKey = typeof body?.claimKey === 'string' && body.claimKey.length > 0 && body.claimKey.length <= 100 ? body.claimKey : null

  const reprint = await prisma.order.updateMany({
    where: { id, accountId, reprintReason: { not: null } },
    data: { reprintReason: null, printClaimKey: claimKey },
  })
  if (reprint.count === 1) return NextResponse.json({ print: true })

  const claimed = await prisma.order.updateMany({
    where: {
      id,
      accountId,
      printedAt: null,
      OR: [{ status: 'PAID' }, { status: 'PLACED', createdBy: { role: 'WAITER' } }],
    },
    data: { printedAt: new Date(), printClaimKey: claimKey },
  })
  if (claimed.count === 1) return NextResponse.json({ print: true })

  const exists = await prisma.order.findFirst({ where: { id, accountId }, select: { printClaimKey: true } })
  if (!exists) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ print: claimKey !== null && exists.printClaimKey === claimKey })
}
