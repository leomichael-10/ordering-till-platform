import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { requireOwner, readSessionCookie } from '../../../../lib/auth'
import { staffAuthErrorResponse as errorResponse } from '../../../../lib/apiErrors'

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

  const items = await prisma.menuItem.findMany({
    where: { accountId: owner.accountId, archived: false },
    orderBy: { sortOrder: 'asc' },
  })
  return NextResponse.json(items)
}

export async function POST(request: Request) {
  let body: { slug?: unknown; name?: unknown; category?: unknown; priceCents?: unknown }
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
    typeof body.name !== 'string' || body.name.trim().length === 0 ||
    !Number.isInteger(body.priceCents) || (body.priceCents as number) < 0 ||
    (body.category !== undefined && body.category !== null && typeof body.category !== 'string')
  ) {
    return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
  }

  const sortOrder = await prisma.menuItem.count({ where: { accountId: owner.accountId } })
  const created = await prisma.menuItem.create({
    data: {
      accountId: owner.accountId,
      name: body.name,
      category: (body.category as string | null | undefined) ?? null,
      priceCents: body.priceCents as number,
      sortOrder,
    },
  })
  return NextResponse.json(created, { status: 201 })
}
