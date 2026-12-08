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

  const events = await prisma.event.findMany({ where: { accountId: owner.accountId } })
  return NextResponse.json(events)
}

export async function POST(request: Request) {
  let body: { slug?: unknown; name?: unknown }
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

  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    return NextResponse.json({ error: 'name must be a non-empty string' }, { status: 400 })
  }

  const account = await prisma.account.findUniqueOrThrow({ where: { id: owner.accountId } })

  const created = await prisma.$transaction(async (tx) => {
    await tx.event.updateMany({ where: { accountId: owner.accountId, isCurrent: true }, data: { isCurrent: false } })
    return tx.event.create({
      data: {
        accountId: owner.accountId,
        name: body.name as string,
        isCurrent: true,
        orderingOpen: true,
        staffDiscountPct: account.staffDiscountPct,
      },
    })
  })

  return NextResponse.json(created, { status: 201 })
}
