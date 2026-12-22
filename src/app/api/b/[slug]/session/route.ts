import { NextResponse } from 'next/server'
import argon2 from 'argon2'
import { prisma } from '../../../../../lib/prisma'
import { createSessionToken, SESSION_COOKIE_NAME } from '../../../../../lib/session'
import { checkRateLimit, getClientIp } from '../../../../../lib/rateLimit'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60

// A valid-format argon2id hash with no real corresponding password. Verified against
// on every rejection path below so an unknown username costs the same time as a wrong
// password — the spec requires sign-in to not be "faster for an unknown username".
const dummyHashPromise = argon2.hash('dummy-password-for-timing-equalization')

function invalidCredentialsResponse() {
  return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 })
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const ip = getClientIp(request)
  // A broad per-IP ceiling catches someone trying many different usernames or businesses;
  // the narrower per-(ip, slug, username) limit below catches brute-forcing one account.
  const ipRateLimit = await checkRateLimit(`session-ip:${ip}`, 60, 60 * 1000)
  if (!ipRateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { slug } = await params

  let body: { username?: unknown; password?: unknown }
  try {
    body = (await request.json()) as { username?: unknown; password?: unknown }
  } catch {
    return invalidCredentialsResponse()
  }
  const { username, password } = body
  if (typeof username !== 'string' || typeof password !== 'string') {
    return invalidCredentialsResponse()
  }

  const rateLimit = await checkRateLimit(`session:${ip}:${slug}:${username}`, 5, 60 * 1000)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const account = await prisma.account.findUnique({ where: { slug } })
  const user = account
    ? await prisma.user.findUnique({ where: { accountId_username: { accountId: account.id, username } } })
    : null

  if (!account || !user || !user.active) {
    await argon2.verify(await dummyHashPromise, password)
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
