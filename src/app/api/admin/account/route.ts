import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import {
  requireOwner,
  readSessionCookie,
  UnauthenticatedError,
  TenantMismatchError,
  ForbiddenRoleError,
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

  const account = await prisma.account.findUniqueOrThrow({ where: { id: owner.accountId } })
  return NextResponse.json(account)
}

export async function PATCH(request: Request) {
  let body: { slug?: unknown; name?: unknown; currency?: unknown; staffDiscountPct?: unknown; codePrefix?: unknown }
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

  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.trim().length === 0)) {
    return NextResponse.json({ error: 'name must be a non-empty string' }, { status: 400 })
  }
  if (body.currency !== undefined && (typeof body.currency !== 'string' || body.currency.trim().length === 0)) {
    return NextResponse.json({ error: 'currency must be a non-empty string' }, { status: 400 })
  }
  if (
    body.staffDiscountPct !== undefined &&
    (!Number.isInteger(body.staffDiscountPct) || (body.staffDiscountPct as number) < 0 || (body.staffDiscountPct as number) > 100)
  ) {
    return NextResponse.json({ error: 'staffDiscountPct must be an integer between 0 and 100' }, { status: 400 })
  }
  if (body.codePrefix !== undefined && (typeof body.codePrefix !== 'string' || !/^[A-Za-z0-9]{2}$/.test(body.codePrefix))) {
    return NextResponse.json({ error: 'codePrefix must be exactly 2 letters or digits' }, { status: 400 })
  }

  const updated = await prisma.account.update({
    where: { id: owner.accountId },
    data: {
      ...(body.name !== undefined ? { name: body.name as string } : {}),
      ...(body.currency !== undefined ? { currency: body.currency as string } : {}),
      ...(body.staffDiscountPct !== undefined ? { staffDiscountPct: body.staffDiscountPct as number } : {}),
      ...(body.codePrefix !== undefined ? { codePrefix: (body.codePrefix as string).toUpperCase() } : {}),
    },
  })
  return NextResponse.json(updated)
}
