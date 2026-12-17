import { NextResponse } from 'next/server'
import argon2 from 'argon2'
import { prisma } from '../../../../lib/prisma'
import { checkRateLimit, getClientIp } from '../../../../lib/rateLimit'
import { ADMIN_COOKIE_NAME, createAdminToken } from '../../../../lib/adminSession'
import { readJson } from '../../../../lib/apiErrors'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60
const dummyHashPromise = argon2.hash('dummy-password-for-timing-equalization')

function invalid() {
  return NextResponse.json({ error: 'Invalid username or password' }, { status: 401 })
}

export async function POST(request: Request) {
  const rateLimit = await checkRateLimit(`admin-session:${getClientIp(request)}`, 5, 60 * 1000)
  if (!rateLimit.allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const body = await readJson<{ username?: unknown; password?: unknown }>(request)
  if (!body || typeof body.username !== 'string' || typeof body.password !== 'string') return invalid()

  const admin = await prisma.platformAdmin.findUnique({ where: { username: body.username } })
  if (!admin || !admin.active) {
    await argon2.verify(await dummyHashPromise, body.password)
    return invalid()
  }
  if (!(await argon2.verify(admin.passwordHash, body.password))) return invalid()

  await prisma.platformAdmin.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } })

  const response = NextResponse.json({ ok: true })
  response.cookies.set(ADMIN_COOKIE_NAME, await createAdminToken(admin.id), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SIXTEEN_HOURS_SECONDS,
  })
  return response
}

export async function DELETE() {
  const response = NextResponse.json({ ok: true })
  response.cookies.set(ADMIN_COOKIE_NAME, '', { path: '/', maxAge: 0 })
  return response
}
