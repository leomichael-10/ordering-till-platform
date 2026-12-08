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

  let body: { slug?: unknown; orderingOpen?: unknown; staffDiscountPct?: unknown; isCurrent?: unknown }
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

  const event = await prisma.event.findUnique({ where: { id } })
  if (!event || event.accountId !== owner.accountId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (body.orderingOpen !== undefined && typeof body.orderingOpen !== 'boolean') {
    return NextResponse.json({ error: 'orderingOpen must be a boolean' }, { status: 400 })
  }
  if (
    body.staffDiscountPct !== undefined &&
    (!Number.isInteger(body.staffDiscountPct) || (body.staffDiscountPct as number) < 0 || (body.staffDiscountPct as number) > 100)
  ) {
    return NextResponse.json({ error: 'staffDiscountPct must be an integer between 0 and 100' }, { status: 400 })
  }
  if (body.isCurrent !== undefined && typeof body.isCurrent !== 'boolean') {
    return NextResponse.json({ error: 'isCurrent must be a boolean' }, { status: 400 })
  }

  if (body.isCurrent === false && event.isCurrent) {
    const anotherCurrent = await prisma.event.findFirst({
      where: { accountId: owner.accountId, isCurrent: true, id: { not: id } },
    })
    if (!anotherCurrent) {
      return NextResponse.json(
        { error: 'Cannot unset the current event directly — create a new event or set another one current instead' },
        { status: 400 }
      )
    }
  }

  const data = {
    ...(body.orderingOpen !== undefined ? { orderingOpen: body.orderingOpen as boolean } : {}),
    ...(body.staffDiscountPct !== undefined ? { staffDiscountPct: body.staffDiscountPct as number } : {}),
  }

  let updated
  if (body.isCurrent === true) {
    updated = await prisma.$transaction(async (tx) => {
      await tx.event.updateMany({ where: { accountId: owner.accountId, isCurrent: true }, data: { isCurrent: false } })
      return tx.event.update({ where: { id }, data: { ...data, isCurrent: true } })
    })
  } else {
    updated = await prisma.event.update({ where: { id }, data })
  }

  return NextResponse.json(updated)
}
