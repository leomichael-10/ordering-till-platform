import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '../../../../lib/prisma'
import { readJson } from '../../../../lib/apiErrors'
import { giftConditionMet } from '../../../../lib/gifts'
import { claimInclude, giftAt, type ClaimWithOrder } from '../../../../lib/giftStore'
import { tillStaff } from '../../../../lib/tillRoute'

type Till = { id: string; slug: string }

async function giftView(claim: ClaimWithOrder, account: Till, lines: { nameSnapshot: string; isGift: boolean }[] | null) {
  const here = giftAt(claim, account)
  if (!here) return null
  const item = here.offer.itemName
    ? await prisma.menuItem.findFirst({ where: { accountId: account.id, name: here.offer.itemName, available: true, archived: false }, select: { id: true } })
    : null
  return {
    claimId: claim.id,
    code: claim.code,
    customerName: claim.name,
    fromBusiness: claim.order.account.name,
    fromCode: claim.order.code,
    gift: here.offer.gift,
    needs: here.offer.needs?.text ?? null,
    conditionMet: lines ? giftConditionMet(here.offer, lines) : null,
    menuItemId: item?.id ?? null,
    usedAt: here.usedAt?.toISOString() ?? null,
  }
}

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 })

/** ?orderId= the gift waiting on an order (or null); ?code= the gift behind a code the customer shows. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const auth = await tillStaff(request, query.get('slug'))
  if ('response' in auth) return auth.response
  const account = { id: auth.staff.accountId, slug: query.get('slug')! }

  const orderId = query.get('orderId')
  if (orderId) {
    const order = await prisma.order.findFirst({
      where: { id: orderId, accountId: account.id },
      include: { lines: { select: { nameSnapshot: true, isGift: true } }, giftLink: { include: { claim: { include: claimInclude } } } },
    })
    if (!order) return notFound()
    return NextResponse.json({ gift: order.giftLink ? await giftView(order.giftLink.claim, account, order.lines) : null })
  }

  const code = (query.get('code') ?? '').trim().toUpperCase()
  const claim = code ? await prisma.giftClaim.findUnique({ where: { code: code.startsWith('G-') ? code : `G-${code}` }, include: claimInclude }) : null
  const gift = claim && (await giftView(claim, account, null))
  return gift ? NextResponse.json({ gift }) : NextResponse.json({ error: 'No gift with this code for this business' }, { status: 404 })
}

/** Gives the gift. The unique key on (claim, business) makes it work once, even on two tills at once. */
export async function POST(request: Request) {
  const body = await readJson<{ slug?: unknown; claimId?: unknown; orderId?: unknown }>(request)
  const auth = await tillStaff(request, body?.slug)
  if ('response' in auth) return auth.response
  const account = { id: auth.staff.accountId, slug: body!.slug as string }
  if (typeof body?.claimId !== 'string' || (body.orderId !== undefined && typeof body.orderId !== 'string')) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const claim = await prisma.giftClaim.findUnique({ where: { id: body.claimId }, include: claimInclude })
  const here = claim && giftAt(claim, account)
  if (!claim || !here) return notFound()

  const orderId = body.orderId as string | undefined
  if (orderId) {
    const order = await prisma.order.findFirst({ where: { id: orderId, accountId: account.id, giftLink: { claimId: claim.id } }, include: { lines: true } })
    if (!order) return notFound()
    if (order.status === 'CANCELLED') return NextResponse.json({ error: 'This order was cancelled' }, { status: 409 })
    if (!giftConditionMet(here.offer, order.lines)) return NextResponse.json({ error: 'The order does not have what this gift needs' }, { status: 409 })
  }

  try {
    await prisma.giftRedemption.create({ data: { claimId: claim.id, accountId: account.id, orderId: orderId ?? null, redeemedById: auth.staff.userId } })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'This gift was already given here' }, { status: 409 })
    }
    throw error
  }
  return NextResponse.json({ given: true }, { status: 201 })
}
