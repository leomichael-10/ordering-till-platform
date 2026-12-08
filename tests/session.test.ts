import { describe, it, expect } from 'vitest'
import { createSessionToken, verifySessionToken, type SessionPayload } from '../src/lib/session'

const payload: SessionPayload = {
  userId: 'user_1', accountId: 'acct_1', role: 'CASHIER', mustChangePassword: false,
}

describe('session tokens', () => {
  it('round-trips a signed token back to the same payload', async () => {
    const token = await createSessionToken(payload)
    const result = await verifySessionToken(token)
    expect(result).toEqual(payload)
  })

  it('rejects a token signed with a different secret', async () => {
    const token = await createSessionToken(payload)
    const originalSecret = process.env.SESSION_SECRET
    process.env.SESSION_SECRET = 'a-completely-different-secret-value'
    const result = await verifySessionToken(token)
    process.env.SESSION_SECRET = originalSecret
    expect(result).toBeNull()
  })

  it('rejects garbage input instead of throwing', async () => {
    await expect(verifySessionToken('not-a-real-token')).resolves.toBeNull()
  })

  it('rejects a token past its expiry', async () => {
    const { SignJWT } = await import('jose')
    const secret = new TextEncoder().encode(process.env.SESSION_SECRET)
    const expiredToken = await new SignJWT(payload)
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(secret)
    await expect(verifySessionToken(expiredToken)).resolves.toBeNull()
  })
})
