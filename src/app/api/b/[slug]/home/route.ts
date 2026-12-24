import { NextResponse } from 'next/server'
import { MustChangePasswordError, readSessionCookie, requireStaff, TenantMismatchError, UnauthenticatedError } from '../../../../../lib/auth'

/** Who the installed app is opening for. Always 200: being signed out here is a normal answer. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const answer = (body: { state: 'signed-in' | 'signed-out' | 'change-password'; role?: string }) =>
    NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } })
  try {
    const staff = await requireStaff(readSessionCookie(request), slug)
    return answer({ state: 'signed-in', role: staff.role })
  } catch (error) {
    if (error instanceof MustChangePasswordError) return answer({ state: 'change-password' })
    if (error instanceof UnauthenticatedError || error instanceof TenantMismatchError) return answer({ state: 'signed-out' })
    throw error
  }
}
