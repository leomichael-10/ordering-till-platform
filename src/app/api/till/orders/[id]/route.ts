import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import { readJson } from '../../../../../lib/apiErrors'
import { tillStaff } from '../../../../../lib/tillRoute'
import { computeTotals } from '../../../../../lib/totals'
import { serializeStaffOrder, staffOrderInclude } from '../../../../../lib/staffOrderView'

// C7: `copyOf` adds a new line copied from an existing line of this order (same name and price),
// so part of a line can become a gift at the price it was taken at.
type LineInput = { lineId?: unknown; menuItemId?: unknown; copyOf?: unknown; qty?: unknown; isGift?: unknown }
type Body = { slug?: unknown; version?: unknown; lines?: unknown; staffDiscount?: unknown; note?: unknown }

const MAX_QTY = 99
const MAX_NOTE = 200

class Conflict extends Error {}

/**
 * Edits an unpaid order with its full new line set (C5). A line with `lineId` is an existing
 * line and keeps the price it was ordered at; a line with `menuItemId` is new and uses the
 * current menu price. Totals are always recomputed here with computeTotals().
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await readJson<Body>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const bad = () => NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  if (!body || !Number.isInteger(body.version) || !Array.isArray(body.lines) || body.lines.length === 0) return bad()
  if (body.staffDiscount !== undefined && typeof body.staffDiscount !== 'boolean') return bad()
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > MAX_NOTE)) return bad()
  const lines = body.lines as LineInput[]
  for (const line of lines) {
    const kinds = [typeof line?.lineId === 'string', typeof line?.menuItemId === 'string', typeof line?.copyOf === 'string']
    if (kinds.filter(Boolean).length !== 1) return bad()
    if (!Number.isInteger(line.qty) || (line.qty as number) < 1 || (line.qty as number) > MAX_QTY) return bad()
    if (typeof line.isGift !== 'boolean') return bad()
  }

  const order = await prisma.order.findFirst({ where: { id, accountId }, include: { lines: true, event: true } })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const conflict = async () => {
    const fresh = await prisma.order.findFirstOrThrow({ where: { id, accountId }, include: staffOrderInclude })
    return NextResponse.json({ error: 'This order changed or is already paid', order: serializeStaffOrder(fresh) }, { status: 409 })
  }
  if (order.version !== body.version || !['PLACED', 'CLAIMED'].includes(order.status)) return conflict()

  const existing = new Map(order.lines.map((line) => [line.id, line]))
  const keptIds = lines.filter((l) => typeof l.lineId === 'string').map((l) => l.lineId as string)
  if (new Set(keptIds).size !== keptIds.length || keptIds.some((lineId) => !existing.has(lineId))) return bad()
  if (lines.some((l) => typeof l.copyOf === 'string' && !existing.has(l.copyOf))) return bad()

  const newItemIds = lines.filter((l) => typeof l.menuItemId === 'string').map((l) => l.menuItemId as string)
  const menuItems = await prisma.menuItem.findMany({
    where: { id: { in: newItemIds }, accountId, available: true, archived: false },
  })
  const menu = new Map(menuItems.map((item) => [item.id, item]))
  if (newItemIds.some((itemId) => !menu.has(itemId))) return bad()

  const priced = lines.map((line) => {
    const qty = line.qty as number
    const isGift = line.isGift as boolean
    if (typeof line.lineId === 'string') {
      const old = existing.get(line.lineId)!
      return { lineId: old.id, unitPriceCents: old.unitPriceCents, qty, isGift }
    }
    if (typeof line.copyOf === 'string') {
      const source = existing.get(line.copyOf)!
      return { menuItemId: source.menuItemId, nameSnapshot: source.nameSnapshot, unitPriceCents: source.unitPriceCents, qty, isGift }
    }
    const item = menu.get(line.menuItemId as string)!
    return { menuItemId: item.id, nameSnapshot: item.name, unitPriceCents: item.priceCents, qty, isGift }
  })

  const staffDiscount = (body.staffDiscount as boolean | undefined) ?? order.staffDiscount
  const discountPct = staffDiscount ? order.event.staffDiscountPct : 0
  const totals = computeTotals(priced, staffDiscount, discountPct)
  const note = body.note === undefined ? order.note : (body.note as string | null)?.trim() || null

  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.order.updateMany({
        where: { id, accountId, version: order.version, status: { in: ['PLACED', 'CLAIMED'] } },
        data: {
          ...totals, staffDiscount, discountPct, note, version: { increment: 1 },
          ...(order.printedAt ? { reprintReason: 'Edited' } : {}),
        },
      })
      if (updated.count !== 1) throw new Conflict()
      await tx.orderLine.deleteMany({ where: { orderId: id, id: { notIn: keptIds } } })
      for (const line of priced) {
        if ('lineId' in line) {
          await tx.orderLine.update({ where: { id: line.lineId }, data: { qty: line.qty, isGift: line.isGift } })
        } else {
          await tx.orderLine.create({
            data: {
              orderId: id, menuItemId: line.menuItemId, nameSnapshot: line.nameSnapshot,
              unitPriceCents: line.unitPriceCents, qty: line.qty, isGift: line.isGift, addedByCashier: true,
            },
          })
        }
      }
    })
  } catch (error) {
    if (error instanceof Conflict) return conflict()
    throw error
  }

  const saved = await prisma.order.findFirstOrThrow({ where: { id, accountId }, include: staffOrderInclude })
  return NextResponse.json(serializeStaffOrder(saved))
}
