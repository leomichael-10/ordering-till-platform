import { SignJWT, jwtVerify } from 'jose'

export const SESSION_COOKIE_NAME = 'session'

export type StaffRole = 'OWNER' | 'CASHIER' | 'WAITER'

export type SessionPayload = {
  userId: string
  accountId: string
  role: StaffRole
  mustChangePassword: boolean
}

function secretKey(): Uint8Array {
  return new TextEncoder().encode(process.env.SESSION_SECRET)
}

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime('16h')
    .sign(secretKey())
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey())
    return {
      userId: payload.userId as string,
      accountId: payload.accountId as string,
      role: payload.role as StaffRole,
      mustChangePassword: payload.mustChangePassword as boolean,
    }
  } catch {
    return null
  }
}
