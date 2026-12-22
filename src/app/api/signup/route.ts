import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import argon2 from 'argon2'
import { prisma } from '../../../lib/prisma'
import { createSessionToken, SESSION_COOKIE_NAME } from '../../../lib/session'
import { defaultCodePrefix } from '../../../lib/codePrefix'
import { checkRateLimit, getClientIp } from '../../../lib/rateLimit'
import { isValidSlugFormat } from '../../../lib/signupSlug'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60

type SignupBody = {
  businessName: string
  slug: string
  username: string
  password: string
  inviteCode: string
}

export async function POST(request: Request) {
  const rateLimit = await checkRateLimit(`signup:${getClientIp(request)}`, 10, 60 * 60 * 1000)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  let body: SignupBody
  try {
    body = (await request.json()) as SignupBody
  } catch {
    return NextResponse.json({ error: 'Malformed request body' }, { status: 400 })
  }
  const { slug, password, inviteCode } = body

  const expectedInviteCode = process.env.INVITE_CODE
  if (!expectedInviteCode || inviteCode !== expectedInviteCode) {
    return NextResponse.json({ error: 'Invalid invite code' }, { status: 401 })
  }

  const businessName = typeof body.businessName === 'string' ? body.businessName.trim() : body.businessName
  const username = typeof body.username === 'string' ? body.username.trim() : body.username

  if (
    typeof businessName !== 'string' || businessName.length === 0 ||
    typeof slug !== 'string' ||
    typeof username !== 'string' || username.length === 0 ||
    typeof password !== 'string'
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  if (!isValidSlugFormat(slug)) {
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

  let created
  try {
    created = await prisma.$transaction(async (tx) => {
      const account = await tx.account.create({
        data: { name: businessName, slug, codePrefix: defaultCodePrefix(slug) },
      })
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
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'That business name is taken' }, { status: 409 })
    }
    throw error
  }
  const { account, user } = created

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
