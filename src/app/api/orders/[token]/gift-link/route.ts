import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import { readJson } from '../../../../../lib/apiErrors'
import { MAX_HELD_GIFTS } from '../../../../../lib/gifts'
import { claimInclude, giftAt } from '../../../../../lib/giftStore'

/**
 * Tells the cashier about a gift: the phone that placed this order sends the gifts it holds, and
 * the first one this business still owes is tied to the order. Separate from placing the order,
 * so nothing here can ever stop or change an order.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const body = await readJson<{ claims?: unknown }>(request)
  if (!Array.isArray(body?.claims) || body.claims.length > MAX_HELD_GIFTS || body.claims.some((c) => typeof c !== 'string')) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  const held = body.claims as string[]

  const order = await prisma.order.findUnique({ where: { token }, include: { account: { select: { id: true, slug: true } }, giftLink: true } })
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // Only the customer's own order, and only until it is paid.
  if (order.giftLink || order.createdById || order.status !== 'PLACED') return NextResponse.json({ linked: order.giftLink !== null })

  const claims = await prisma.giftClaim.findMany({ where: { token: { in: held } }, include: { ...claimInclude, links: { include: { order: { select: { accountId: true, status: true } } } } } })
  const usable = held
    .map((heldToken) => claims.find((claim) => claim.token === heldToken))
    .find((claim) => {
      if (!claim) return false
      const here = giftAt(claim, order.account)
      // Already waiting on another open order here: two orders must not both promise it.
      const waiting = claim.links.some((link) => link.order.accountId === order.accountId && link.order.status === 'PLACED')
      return here !== null && here.usedAt === null && !waiting
    })
  if (!usable) return NextResponse.json({ linked: false })
  await prisma.giftLink.upsert({ where: { orderId: order.id }, create: { orderId: order.id, claimId: usable.id }, update: {} })
  return NextResponse.json({ linked: true })
}
