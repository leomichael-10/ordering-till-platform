import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../lib/prisma'
import { readJson } from '../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../lib/tillRoute'

/**
 * Claims the right to print an order. Only the first till to call this gets `print: true`,
 * so two laptops with printing switched on never print the same ticket twice.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const claimed = await prisma.order.updateMany({
    where: { id, accountId, status: 'PAID', printedAt: null },
    data: { printedAt: new Date() },
  })
  if (claimed.count === 1) return NextResponse.json({ print: true })

  const exists = await prisma.order.findFirst({ where: { id, accountId }, select: { id: true } })
  if (!exists) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ print: false })
}
