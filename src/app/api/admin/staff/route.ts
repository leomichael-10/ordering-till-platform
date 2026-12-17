import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import argon2 from 'argon2'
import { prisma } from '../../../../lib/prisma'
import {
  requireOwner,
  readSessionCookie,
  UnauthenticatedError,
  TenantMismatchError,
  ForbiddenRoleError,
  userPublicSelect,
} from '../../../../lib/auth'

function errorResponse(error: unknown) {
  if (error instanceof UnauthenticatedError) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }
  if (error instanceof ForbiddenRoleError) {
    return NextResponse.json({ error: 'Owner role required' }, { status: 403 })
  }
  if (error instanceof TenantMismatchError) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  throw error
}

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get('slug')
  if (typeof slug !== 'string') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  let owner
  try {
    owner = await requireOwner(readSessionCookie(request), slug)
  } catch (error) {
    return errorResponse(error)
  }

  const users = await prisma.user.findMany({ where: { accountId: owner.accountId }, select: userPublicSelect })
  return NextResponse.json(users)
}

export async function POST(request: Request) {
  let body: { slug?: unknown; username?: unknown; displayName?: unknown; role?: unknown; password?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Malformed request body' }, { status: 400 })
  }

  if (typeof body.slug !== 'string') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  let owner
  try {
    owner = await requireOwner(readSessionCookie(request), body.slug)
  } catch (error) {
    return errorResponse(error)
  }

  if (
    typeof body.username !== 'string' || body.username.trim().length === 0 ||
    typeof body.displayName !== 'string' || body.displayName.trim().length === 0 ||
    (body.role !== 'OWNER' && body.role !== 'CASHIER' && body.role !== 'WAITER') ||
    typeof body.password !== 'string' || body.password.length < 8
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const passwordHash = await argon2.hash(body.password)

  try {
    const created = await prisma.user.create({
      data: {
        accountId: owner.accountId,
        username: body.username,
        displayName: body.displayName,
        role: body.role,
        passwordHash,
        mustChangePassword: true,
      },
      select: userPublicSelect,
    })
    return NextResponse.json(created, { status: 201 })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'That username is taken' }, { status: 409 })
    }
    throw error
  }
}
