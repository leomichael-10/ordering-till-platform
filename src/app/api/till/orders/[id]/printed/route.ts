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
  const body = await readJson<{ slug?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const reprint = await prisma.order.updateMany({
    where: { id, accountId, reprintReason: { not: null } },
    data: { reprintReason: null },
  })
  if (reprint.count === 1) return NextResponse.json({ print: true })

  const claimed = await prisma.order.updateMany({
    where: {
      id,
      accountId,
      printedAt: null,
      OR: [{ status: 'PAID' }, { status: 'PLACED', createdBy: { role: 'WAITER' } }],
    },
    data: { printedAt: new Date() },
  })
  if (claimed.count === 1) return NextResponse.json({ print: true })

  const exists = await prisma.order.findFirst({ where: { id, accountId }, select: { id: true } })
  if (!exists) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ print: false })
}
