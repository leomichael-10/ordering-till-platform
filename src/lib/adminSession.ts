import { SignJWT, jwtVerify } from 'jose'
import { prisma } from './prisma'
import { UnauthenticatedError, TenantMismatchError } from './auth'

/**
 * The cross-business admin signs in separately from business staff, with its own cookie and a
 * token audience that a staff session token never carries (and vice versa), so neither can be
 * used as the other.
 */
export const ADMIN_COOKIE_NAME = 'admin_session'
const AUDIENCE = 'platform-admin'

function secretKey(): Uint8Array {
  return new TextEncoder().encode(process.env.SESSION_SECRET)
}

export async function createAdminToken(adminId: string): Promise<string> {
  return new SignJWT({ adminId })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience(AUDIENCE)
    .setExpirationTime('16h')
    .sign(secretKey())
}

export async function verifyAdminToken(token: string): Promise<{ adminId: string } | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(), { audience: AUDIENCE })
    return typeof payload.adminId === 'string' ? { adminId: payload.adminId } : null
  } catch {
    return null
  }
}

export function readAdminCookie(request: Request): string | undefined {
  const header = request.headers.get('cookie')
  if (!header) return undefined
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === ADMIN_COOKIE_NAME) return rest.join('=')
  }
  return undefined
}

export type AdminContext = {
  adminId: string
  displayName: string
  accounts: { id: string; name: string; slug: string; currency: string }[]
}

/** The signed-in admin and the businesses linked to it. Reads `active` from the database. */
export async function requireAdmin(cookieValue: string | undefined): Promise<AdminContext> {
  if (!cookieValue) throw new UnauthenticatedError('No admin session')
  const payload = await verifyAdminToken(cookieValue)
  if (!payload) throw new UnauthenticatedError('Invalid or expired admin session')

  const admin = await prisma.platformAdmin.findUnique({
    where: { id: payload.adminId },
    include: { accounts: { include: { account: { select: { id: true, name: true, slug: true, currency: true } } } } },
  })
  if (!admin || !admin.active) throw new UnauthenticatedError('Admin is no longer active')

  return {
    adminId: admin.id,
    displayName: admin.displayName,
    accounts: admin.accounts.map((link) => link.account).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

/** Narrows the admin to one linked business. A business it is not linked to is a 404. */
export function adminAccount(admin: AdminContext, slug: string) {
  const account = admin.accounts.find((candidate) => candidate.slug === slug)
  if (!account) throw new TenantMismatchError('Admin is not linked to this business')
  return account
}
