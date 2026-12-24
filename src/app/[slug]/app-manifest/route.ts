import { NextResponse } from 'next/server'
import { businessManifest } from '../../../lib/businessApp'
import { prisma } from '../../../lib/prisma'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const account = await prisma.account.findUnique({ where: { slug }, select: { name: true, slug: true, accentColor: true } })
  if (!account) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(businessManifest(account), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300' },
  })
}
