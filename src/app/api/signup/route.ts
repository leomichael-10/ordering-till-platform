import { NextResponse } from 'next/server'
import argon2 from 'argon2'
import { prisma } from '../../../lib/prisma'
import { createSessionToken, SESSION_COOKIE_NAME } from '../../../lib/session'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60
const RESERVED_SLUGS = ['api', 'signup', 'o', 'admin', 'till', 'staff', '_next']
const SLUG_PATTERN = /^[a-z0-9-]+$/

type SignupBody = {
  businessName: string
  slug: string
  username: string
  password: string
  inviteCode: string
}

export async function POST(request: Request) {
  const { businessName, slug, username, password, inviteCode } = (await request.json()) as SignupBody

  if (inviteCode !== process.env.INVITE_CODE) {
    return NextResponse.json({ error: 'Invalid invite code' }, { status: 401 })
  }

  if (!SLUG_PATTERN.test(slug) || RESERVED_SLUGS.includes(slug)) {
    return NextResponse.json({ error: 'That slug is not allowed' }, { status: 400 })
  }

  const existingAccount = await prisma.account.findUnique({ where: { slug } })
  if (existingAccount) {
    return NextResponse.json({ error: 'That business name is taken' }, { status: 409 })
  }

  if (password.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const passwordHash = await argon2.hash(password)

  const { account, user } = await prisma.$transaction(async (tx) => {
    const account = await tx.account.create({ data: { name: businessName, slug } })
    const user = await tx.user.create({
      data: {
        accountId: account.id,
        username,
        passwordHash,
        displayName: username,
        role: 'OWNER',
        mustChangePassword: false,
      },
    })
    await tx.event.create({
      data: {
        accountId: account.id,
        name: 'First event',
        isCurrent: true,
        orderingOpen: true,
        staffDiscountPct: account.staffDiscountPct,
      },
    })
    return { account, user }
  })

  const token = await createSessionToken({
    userId: user.id,
    accountId: account.id,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  })

  const response = NextResponse.json({ slug: account.slug })
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SIXTEEN_HOURS_SECONDS,
  })
  return response
}
