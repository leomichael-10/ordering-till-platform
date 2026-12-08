import { NextResponse } from 'next/server'
import { prisma } from '../../../../../lib/prisma'
import {
  requireOwner,
  readSessionCookie,
  UnauthenticatedError,
  TenantMismatchError,
  ForbiddenRoleError,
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

  let body: {
    slug?: unknown
    name?: unknown
    category?: unknown
    priceCents?: unknown
    available?: unknown
    sortOrder?: unknown
  }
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

  const item = await prisma.menuItem.findUnique({ where: { id } })
  if (!item || item.accountId !== owner.accountId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (body.priceCents !== undefined && (!Number.isInteger(body.priceCents) || (body.priceCents as number) < 0)) {
    return NextResponse.json({ error: 'priceCents must be a non-negative integer' }, { status: 400 })
  }
  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.trim().length === 0)) {
    return NextResponse.json({ error: 'name must be a non-empty string' }, { status: 400 })
  }
  if (body.category !== undefined && body.category !== null && typeof body.category !== 'string') {
    return NextResponse.json({ error: 'category must be a string or null' }, { status: 400 })
  }
  if (body.available !== undefined && typeof body.available !== 'boolean') {
    return NextResponse.json({ error: 'available must be a boolean' }, { status: 400 })
  }
  if (body.sortOrder !== undefined && !Number.isInteger(body.sortOrder)) {
    return NextResponse.json({ error: 'sortOrder must be an integer' }, { status: 400 })
  }

  const updated = await prisma.menuItem.update({
    where: { id },
    data: {
      ...(body.name !== undefined ? { name: body.name as string } : {}),
      ...(body.category !== undefined ? { category: body.category as string | null } : {}),
      ...(body.priceCents !== undefined ? { priceCents: body.priceCents as number } : {}),
      ...(body.available !== undefined ? { available: body.available as boolean } : {}),
      ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder as number } : {}),
    },
  })
  return NextResponse.json(updated)
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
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

  const item = await prisma.menuItem.findUnique({ where: { id } })
  if (!item || item.accountId !== owner.accountId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const lineCount = await prisma.orderLine.count({ where: { menuItemId: id } })
  if (lineCount === 0) {
    await prisma.menuItem.delete({ where: { id } })
  } else {
    await prisma.menuItem.update({ where: { id }, data: { available: false, archived: true } })
  }
  return new NextResponse(null, { status: 204 })
}
