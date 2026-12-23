import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { requireOwner, readSessionCookie } from '../../../../lib/auth'
import { staffAuthErrorResponse as errorResponse } from '../../../../lib/apiErrors'
import { parseAccentColor } from '../../../../lib/accent'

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
  let body: { slug?: unknown; name?: unknown; currency?: unknown; staffDiscountPct?: unknown; codePrefix?: unknown; dayStartHour?: unknown; accentColor?: unknown }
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

  if (
    body.dayStartHour !== undefined &&
    (!Number.isInteger(body.dayStartHour) || (body.dayStartHour as number) < 0 || (body.dayStartHour as number) > 23)
  ) {
    return NextResponse.json({ error: 'dayStartHour must be a whole hour from 0 to 23' }, { status: 400 })
  }

  // F2: '#rgb' or '#rrggbb', or null to go back to the default colour.
  const accentColor = body.accentColor === null ? null : parseAccentColor(body.accentColor)
  if (body.accentColor !== undefined && accentColor === undefined) {
    return NextResponse.json({ error: 'accentColor must be a colour like #b45309, or null' }, { status: 400 })
  }

  const updated = await prisma.account.update({
    where: { id: owner.accountId },
    data: {
      ...(body.name !== undefined ? { name: body.name as string } : {}),
      ...(body.currency !== undefined ? { currency: body.currency as string } : {}),
      ...(body.staffDiscountPct !== undefined ? { staffDiscountPct: body.staffDiscountPct as number } : {}),
      ...(body.codePrefix !== undefined ? { codePrefix: (body.codePrefix as string).toUpperCase() } : {}),
      ...(body.dayStartHour !== undefined ? { dayStartHour: body.dayStartHour as number } : {}),
      ...(accentColor !== undefined ? { accentColor } : {}),
    },
  })
  return NextResponse.json(updated)
}
