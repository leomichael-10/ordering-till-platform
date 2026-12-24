import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../../../lib/prisma'
import { readJson } from '../../../../../lib/apiErrors'
import { giftConditionMet, giftState, normalizePhone } from '../../../../../lib/gifts'
import { claimInclude, customerClaimView, giftAt } from '../../../../../lib/giftStore'
import { generateCodeSuffix, generateOrderToken } from '../../../../../lib/orderIdentity'
import { checkRateLimit, getClientIp } from '../../../../../lib/rateLimit'

const MAX_NAME = 60

const include = {
  account: { select: { id: true, slug: true } },
  lines: { select: { nameSnapshot: true, isGift: true } },
  giftClaim: { include: claimInclude },
  giftLink: { include: { claim: { include: claimInclude } } },
} satisfies Prisma.OrderInclude

type OrderWithGifts = Prisma.OrderGetPayload<{ include: typeof include }>

async function view(order: OrderWithGifts) {
  const linked = order.giftLink ? giftAt(order.giftLink.claim, order.account) : null
  return {
    state: order.giftClaim ? 'claimed' : giftState({ ...order, slug: order.account.slug }),
    claim: order.giftClaim ? await customerClaimView(order.giftClaim) : null,
    // A gift earned at another business that this order can use.
    incoming: linked
      ? { gift: linked.offer.gift, needs: linked.offer.needs?.text ?? null, conditionMet: giftConditionMet(linked.offer, order.lines), used: linked.usedAt !== null }
      : null,
  }
}

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

/** The gift side of a customer's ticket. Whoever holds the ticket link may see it, like the ticket. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const order = await prisma.order.findUnique({ where: { token }, include })
  return order ? NextResponse.json(await view(order)) : notFound()
}

/** The customer leaves a name and phone number to get the gifts. Sending it again changes nothing. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const limit = await checkRateLimit(`gift-ip:${getClientIp(request)}`, 100, 60_000)
  if (!limit.allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 })

  const { token } = await params
  const body = await readJson<{ name?: unknown; phone?: unknown }>(request)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const phone = typeof body?.phone === 'string' && body.phone.length <= 40 ? normalizePhone(body.phone) : null
  if (name.length === 0 || name.length > MAX_NAME) return NextResponse.json({ error: 'name' }, { status: 400 })
  if (!phone) return NextResponse.json({ error: 'phone' }, { status: 400 })

  const order = await prisma.order.findUnique({ where: { token }, include })
  if (!order) return notFound()
  if (!order.giftClaim) {
    if (giftState({ ...order, slug: order.account.slug }) !== 'ready') {
      return NextResponse.json({ error: 'This order has not earned a gift' }, { status: 409 })
    }
    for (let attempt = 0; ; attempt++) {
      try {
        await prisma.giftClaim.create({
          data: { orderId: order.id, name, phone, token: generateOrderToken(), code: `G-${generateCodeSuffix(5)}` },
        })
        break
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002' || attempt >= 4) throw error
        // A double tap already saved it, or the short code was taken: only the second needs another try.
        if (await prisma.giftClaim.findUnique({ where: { orderId: order.id } })) break
      }
    }
  }
  return NextResponse.json(await view(await prisma.order.findUniqueOrThrow({ where: { token }, include })))
}
