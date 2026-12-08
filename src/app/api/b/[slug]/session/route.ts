import { NextResponse } from 'next/server'
import argon2 from 'argon2'
import { prisma } from '../../../../../lib/prisma'
import { createSessionToken, SESSION_COOKIE_NAME } from '../../../../../lib/session'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60

function invalidCredentialsResponse() {
  return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 })
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { username, password } = (await request.json()) as { username: string; password: string }

  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account) {
    return invalidCredentialsResponse()
  }

  const user = await prisma.user.findUnique({
    where: { accountId_username: { accountId: account.id, username } },
  })
  if (!user || !user.active) {
    return invalidCredentialsResponse()
  }

  const passwordValid = await argon2.verify(user.passwordHash, password)
  if (!passwordValid) {
    return invalidCredentialsResponse()
  }

  const token = await createSessionToken({
    userId: user.id,
    accountId: account.id,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  })

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })

  const response = NextResponse.json({ role: user.role, mustChangePassword: user.mustChangePassword })
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SIXTEEN_HOURS_SECONDS,
  })
  return response
}
