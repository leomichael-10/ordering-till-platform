import type { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { GIFT_OFFERS, giftOfferFor, giftState } from './gifts'

export const claimInclude = {
  order: { select: { code: true, status: true, totalCents: true, collectedAt: true, account: { select: { id: true, slug: true, name: true } } } },
  redemptions: { select: { accountId: true, redeemedAt: true } },
} satisfies Prisma.GiftClaimInclude

export type ClaimWithOrder = Prisma.GiftClaimGetPayload<{ include: typeof claimInclude }>

/** Still a paid, handed-over order: a void or an undone hand-over takes the gift back. */
export function claimIsValid(claim: ClaimWithOrder): boolean {
  const { order } = claim
  return giftState({ slug: order.account.slug, status: order.status, totalCents: order.totalCents, collectedAt: order.collectedAt }) === 'ready'
}

/** What this claim is worth at one business, or null: a gift is never given by the business that earned it. */
export function giftAt(claim: ClaimWithOrder, account: { id: string; slug: string }) {
  const offer = giftOfferFor(account.slug)
  if (!offer || claim.order.account.id === account.id || !claimIsValid(claim)) return null
  return { offer, usedAt: claim.redemptions.find((r) => r.accountId === account.id)?.redeemedAt ?? null }
}

/** The customer's view: the code and each other business's gift. Never the name or phone number. */
export async function customerClaimView(claim: ClaimWithOrder) {
  const accounts = await prisma.account.findMany({
    where: { slug: { in: Object.keys(GIFT_OFFERS) }, id: { not: claim.order.account.id } },
    select: { id: true, slug: true, name: true },
    orderBy: { createdAt: 'asc' },
  })
  return {
    token: claim.token,
    code: claim.code,
    gifts: accounts.flatMap((account) => {
      const here = giftAt(claim, account)
      return here
        ? [{ slug: account.slug, businessName: account.name, gift: here.offer.gift, needs: here.offer.needs?.text ?? null, used: here.usedAt !== null }]
        : []
    }),
  }
}
