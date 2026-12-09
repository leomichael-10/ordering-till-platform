import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../../../lib/prisma'
import { computeTotals } from '../../../../../lib/totals'
import { generateOrderToken, generateCodeSuffix } from '../../../../../lib/orderIdentity'
import { checkRateLimit, getClientIp } from '../../../../../lib/rateLimit'

type OrderRequestBody = {
  idempotencyKey?: unknown
  lines?: unknown
}

type CartLine = { menuItemId: string; qty: number }

function isValidCartLine(line: unknown): line is CartLine {
  return (
    typeof line === 'object' && line !== null &&
    typeof (line as { menuItemId?: unknown }).menuItemId === 'string' &&
    Number.isInteger((line as { qty?: unknown }).qty) &&
    (line as { qty: number }).qty >= 1 &&
    (line as { qty: number }).qty <= 99
  )
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const rateLimit = await checkRateLimit(`orders:${getClientIp(request)}`, 10, 60_000)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { slug } = await params

  let body: OrderRequestBody
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request body' }, { status: 400 })
  }

  const { idempotencyKey, lines } = body
  if (
    typeof idempotencyKey !== 'string' || idempotencyKey.length === 0 || idempotencyKey.length > 100 ||
    !Array.isArray(lines) || lines.length === 0 || lines.length > 50 ||
    !lines.every(isValidCartLine)
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  const cartLines = lines as CartLine[]

  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const existing = await prisma.order.findUnique({ where: { idempotencyKey } })
  if (existing) {
    if (existing.accountId !== account.id) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    return NextResponse.json(
      { token: existing.token, code: existing.code, totalCents: existing.totalCents },
      { status: 201 }
    )
  }

  const currentEvent = await prisma.event.findFirst({ where: { accountId: account.id, isCurrent: true } })
  if (!currentEvent || !currentEvent.orderingOpen) {
    return NextResponse.json({ error: 'Ordering is closed for this business right now' }, { status: 409 })
  }

  const resolvedLines: { line: CartLine; item: { id: string; name: string; priceCents: number } }[] = []
  for (const line of cartLines) {
    const item = await prisma.menuItem.findFirst({ where: { id: line.menuItemId, accountId: account.id } })
    if (!item || item.archived || !item.available) {
      return NextResponse.json(
        { error: 'Item no longer available', menuItemId: line.menuItemId, ...(item ? { name: item.name } : {}) },
        { status: 409 }
      )
    }
    resolvedLines.push({ line, item })
  }

  const totals = computeTotals(
    resolvedLines.map(({ line, item }) => ({ unitPriceCents: item.priceCents, qty: line.qty, isGift: false })),
    false,
    0
  )

  const token = generateOrderToken()

  let created: { token: string; code: string; totalCents: number } | undefined
  for (let attempt = 0; attempt < 5 && !created; attempt++) {
    const code = `${account.codePrefix}-${generateCodeSuffix()}`
    try {
      created = await prisma.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            accountId: account.id,
            eventId: currentEvent.id,
            token,
            code,
            idempotencyKey,
            subtotalCents: totals.subtotalCents,
            giftCents: totals.giftCents,
            discountCents: totals.discountCents,
            totalCents: totals.totalCents,
          },
        })
        await tx.orderLine.createMany({
          data: resolvedLines.map(({ line, item }) => ({
            orderId: order.id,
            menuItemId: item.id,
            nameSnapshot: item.name,
            unitPriceCents: item.priceCents,
            qty: line.qty,
          })),
        })
        return order
      })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error
      }
      // Either a concurrent request won the idempotencyKey race, or this attempt's
      // (eventId, code) suffix collided — tell which by checking for the winner.
      const winner = await prisma.order.findUnique({ where: { idempotencyKey } })
      if (winner) {
        if (winner.accountId !== account.id) {
          return NextResponse.json({ error: 'Not found' }, { status: 404 })
        }
        return NextResponse.json(
          { token: winner.token, code: winner.code, totalCents: winner.totalCents },
          { status: 201 }
        )
      }
      if (attempt === 4) {
        return NextResponse.json({ error: 'Could not generate a unique order code' }, { status: 500 })
      }
    }
  }

  if (!created) {
    return NextResponse.json({ error: 'Could not generate a unique order code' }, { status: 500 })
  }

  return NextResponse.json({ token: created.token, code: created.code, totalCents: created.totalCents }, { status: 201 })
}
