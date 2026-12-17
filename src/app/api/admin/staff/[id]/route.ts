import { NextResponse } from 'next/server'
import argon2 from 'argon2'
import { prisma } from '../../../../../lib/prisma'
import {
  requireOwner,
  readSessionCookie,
  UnauthenticatedError,
  TenantMismatchError,
  ForbiddenRoleError,
  userPublicSelect,
} from '../../../../../lib/auth'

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

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  let body: { slug?: unknown; displayName?: unknown; role?: unknown; active?: unknown; password?: unknown }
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

  const user = await prisma.user.findUnique({ where: { id } })
  if (!user || user.accountId !== owner.accountId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (body.displayName !== undefined && (typeof body.displayName !== 'string' || body.displayName.trim().length === 0)) {
    return NextResponse.json({ error: 'displayName must be a non-empty string' }, { status: 400 })
  }
  if (body.role !== undefined && body.role !== 'OWNER' && body.role !== 'CASHIER' && body.role !== 'WAITER') {
    return NextResponse.json({ error: 'role must be OWNER, CASHIER or WAITER' }, { status: 400 })
  }
  if (body.active !== undefined && typeof body.active !== 'boolean') {
    return NextResponse.json({ error: 'active must be a boolean' }, { status: 400 })
  }
  if (body.password !== undefined && (typeof body.password !== 'string' || body.password.length < 8)) {
    return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
  }

  const losingOwnerStatus =
    user.role === 'OWNER' &&
    ((body.active === false) || (body.role !== undefined && body.role !== 'OWNER'))
  if (losingOwnerStatus) {
    const otherActiveOwners = await prisma.user.count({
      where: { accountId: owner.accountId, role: 'OWNER', active: true, id: { not: id } },
    })
    if (otherActiveOwners === 0) {
      return NextResponse.json({ error: 'An account must keep at least one active owner' }, { status: 400 })
    }
  }

  const passwordHash = body.password !== undefined ? await argon2.hash(body.password as string) : undefined

  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...(body.displayName !== undefined ? { displayName: body.displayName as string } : {}),
      ...(body.role !== undefined ? { role: body.role as 'OWNER' | 'CASHIER' | 'WAITER' } : {}),
      ...(body.active !== undefined ? { active: body.active as boolean } : {}),
      ...(passwordHash !== undefined ? { passwordHash, mustChangePassword: true } : {}),
    },
    select: userPublicSelect,
  })
  return NextResponse.json(updated)
}
