import { ImageResponse } from 'next/og'
import { NextResponse } from 'next/server'
import { readableTextOn } from '../../../../lib/accent'
import { APP_ICON_SIZES, appIconColor } from '../../../../lib/businessApp'
import { prisma } from '../../../../lib/prisma'

/** The business's order-code letters (CH, M9, LO) on its colour, inside the maskable safe zone. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; size: string }> }) {
  const { slug, size: rawSize } = await params
  const size = APP_ICON_SIZES.find((allowed) => String(allowed) === rawSize)
  const account = size && (await prisma.account.findUnique({ where: { slug }, select: { codePrefix: true, accentColor: true } }))
  if (!size || !account) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const background = appIconColor(slug, account.accentColor)
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
          background, color: readableTextOn(background), fontSize: size * 0.42, fontWeight: 700,
        }}
      >
        {account.codePrefix}
      </div>
    ),
    { width: size, height: size, headers: { 'Cache-Control': 'public, max-age=3600' } }
  )
}
