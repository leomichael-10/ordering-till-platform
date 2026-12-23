import { NextResponse } from 'next/server'
import { prisma } from '../../../../../../../lib/prisma'
import { readJson } from '../../../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../../../lib/staffOrderView'

const UNDO_WINDOW_MS = 60_000

/** Undoes a hand-over within 60 seconds of it happening: a mis-scan or a mis-tap, caught in time. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<{ slug?: unknown; version?: unknown }>(request)
  if (typeof body?.version !== 'number') {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  const auth = await tillStaff(request, body.slug)
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const updated = await prisma.order.updateMany({
    where: { id, accountId, collectedAt: { gte: new Date(Date.now() - UNDO_WINDOW_MS) }, version: body.version },
    data: { collectedAt: null, collectedById: null, version: { increment: 1 } },
  })

  const order = await prisma.order.findFirst({ where: { id, accountId }, include: staffOrderInclude })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (updated.count === 1) return NextResponse.json(serializeStaffOrder(order))

  const reason = !order.collectedAt
    ? 'This order was not handed over'
    : order.collectedAt.getTime() < Date.now() - UNDO_WINDOW_MS
      ? 'Too late to undo this hand-over'
      : 'This order changed'
  return NextResponse.json({ error: reason, order: serializeStaffOrder(order) }, { status: 409 })
}
