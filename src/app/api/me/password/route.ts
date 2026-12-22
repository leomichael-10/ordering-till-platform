import { NextResponse } from 'next/server'
import argon2 from 'argon2'
import { prisma } from '../../../../lib/prisma'
import { createSessionToken, SESSION_COOKIE_NAME } from '../../../../lib/session'
import { requireStaff, UnauthenticatedError } from '../../../../lib/auth'

const SIXTEEN_HOURS_SECONDS = 16 * 60 * 60

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return undefined
}

export async function POST(request: Request) {
  let body: { slug?: unknown; currentPassword?: unknown; newPassword?: unknown }
  try {
    body = (await request.json()) as { slug?: unknown; currentPassword?: unknown; newPassword?: unknown }
  } catch {
    return NextResponse.json({ error: 'Malformed request body' }, { status: 400 })
  }

  if (typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }
  const { currentPassword, newPassword } = body as { currentPassword: string; newPassword: string }

  if (typeof body.slug !== 'string') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  const slug = body.slug

  const cookieValue = readCookie(request, SESSION_COOKIE_NAME)

  let staff
  try {
    staff = await requireStaff(cookieValue, slug, { allowMustChangePassword: true })
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
    }
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const user = await prisma.user.findUniqueOrThrow({ where: { id: staff.userId } })
  const currentPasswordValid = await argon2.verify(user.passwordHash, currentPassword)
  if (!currentPasswordValid) {
    return NextResponse.json({ error: 'Current password is incorrect' }, { status: 401 })
  }

  if (newPassword.length < 8) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const newPasswordHash = await argon2.hash(newPassword)
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: newPasswordHash, mustChangePassword: false },
  })

  const token = await createSessionToken({
    userId: staff.userId,
    accountId: staff.accountId,
    role: staff.role,
    mustChangePassword: false,
  })

  const response = NextResponse.json({ role: staff.role })
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SIXTEEN_HOURS_SECONDS,
  })
  return response
}
