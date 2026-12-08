import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import middleware from '../src/middleware'
import { createSessionToken } from '../src/lib/session'

function requestFor(path: string, cookie?: string) {
  const request = new NextRequest(new URL(path, 'http://localhost'))
  if (cookie) request.cookies.set('session', cookie)
  return request
}

describe('middleware', () => {
  it('redirects to /[slug]/staff when there is no session cookie', async () => {
    const response = await middleware(requestFor('/choco/till'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toContain('/choco/staff')
  })

  it('redirects to /[slug]/staff when the token is invalid', async () => {
    const response = await middleware(requestFor('/choco/admin', 'garbage-token'))
    expect(response.headers.get('location')).toContain('/choco/staff')
  })

  it('redirects a cashier away from /[slug]/admin/* to /[slug]/till', async () => {
    const cookie = await createSessionToken({ userId: 'u1', accountId: 'a1', role: 'CASHIER', mustChangePassword: false })
    const response = await middleware(requestFor('/choco/admin', cookie))
    expect(response.headers.get('location')).toContain('/choco/till')
  })

  it('redirects to /[slug]/change-password when mustChangePassword is set', async () => {
    const cookie = await createSessionToken({ userId: 'u1', accountId: 'a1', role: 'CASHIER', mustChangePassword: true })
    const response = await middleware(requestFor('/choco/till', cookie))
    expect(response.headers.get('location')).toContain('/choco/change-password')
  })

  it('passes a valid owner token through to /[slug]/admin', async () => {
    const cookie = await createSessionToken({ userId: 'u1', accountId: 'a1', role: 'OWNER', mustChangePassword: false })
    const response = await middleware(requestFor('/choco/admin', cookie))
    expect(response.status).toBe(200)
  })

  it('does not redirect requests under /api/*, even though they share a path shape with the guarded routes', async () => {
    const response = await middleware(requestFor('/api/admin/x'))
    expect(response.status).toBe(200)
  })
})
