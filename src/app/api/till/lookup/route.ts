import { NextResponse } from 'next/server'
import { prisma } from '../../../../lib/prisma'
import { tillStaff } from '../../../../lib/tillRoute'
import { serializeStaffOrder, staffOrderInclude } from '../../../../lib/staffOrderView'
import { parseLookupQuery } from '../../../../lib/lookupQuery'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const auth = await tillStaff(request, url.searchParams.get('slug'))
  if ('response' in auth) return auth.response
  const { accountId } = auth.staff

  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } })
  const query = parseLookupQuery(url.searchParams.get('q') ?? '', account.codePrefix)
  if (!query) return NextResponse.json({ error: 'Not an order for this business' }, { status: 404 })

  const order =
    'token' in query
      ? await prisma.order.findFirst({ where: { token: query.token, accountId }, include: staffOrderInclude })
      : await prisma.order.findFirst({
          // A device-offered code might have lost the race to another order and been given a
          // different final code; it stays searchable via requestedCode either way.
          where: { accountId, OR: [{ code: query.code }, { requestedCode: query.code }] },
          include: staffOrderInclude,
          // Codes are unique within an event; prefer the current event, then the newest.
          orderBy: [{ event: { isCurrent: 'desc' } }, { placedAt: 'desc' }],
        })

  if (!order) return NextResponse.json({ error: 'Not an order for this business' }, { status: 404 })
  return NextResponse.json(serializeStaffOrder(order))
}
