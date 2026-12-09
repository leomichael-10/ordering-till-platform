import { prisma } from './prisma'
import { verifySessionToken, SESSION_COOKIE_NAME } from './session'

export function readSessionCookie(request: Request): string | undefined {
  const header = request.headers.get('cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === SESSION_COOKIE_NAME) return rest.join('=')
  }
  return undefined
}

export class UnauthenticatedError extends Error {}
export class TenantMismatchError extends Error {}
export class ForbiddenRoleError extends Error {}

export const userPublicSelect = {
  id: true,
  accountId: true,
  username: true,
  displayName: true,
  role: true,
  active: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
} as const

export async function requireStaff(
  cookieValue: string | undefined,
  slug: string
): Promise<{ userId: string; accountId: string; role: 'OWNER' | 'CASHIER'; displayName: string }> {
  if (!cookieValue) {
    throw new UnauthenticatedError('No session cookie')
  }

  const payload = await verifySessionToken(cookieValue)
  if (!payload) {
    throw new UnauthenticatedError('Invalid or expired session')
  }

  const account = await prisma.account.findUnique({ where: { slug } })
  if (!account || account.id !== payload.accountId) {
    throw new TenantMismatchError('Session does not belong to this account')
  }

  const user = await prisma.user.findUnique({ where: { id: payload.userId } })
  if (!user || !user.active) {
    throw new UnauthenticatedError('User is no longer active')
  }

  return { userId: user.id, accountId: account.id, role: user.role, displayName: user.displayName }
}

export async function requireOwner(
  cookieValue: string | undefined,
  slug: string
): Promise<{ userId: string; accountId: string; role: 'OWNER'; displayName: string }> {
  const staff = await requireStaff(cookieValue, slug)
  if (staff.role !== 'OWNER') {
    throw new ForbiddenRoleError('Owner role required')
  }
  return { ...staff, role: 'OWNER' }
}
