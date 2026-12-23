import { describe, it, expect, vi } from 'vitest'
import { isSessionExpired, safeNextPath, signInPath, installUnauthorizedRedirect } from '../src/lib/sessionExpiry'

describe('session expiry (C12)', () => {
  it('treats a 401 from our own API as an expired session', () => {
    expect(isSessionExpired(401, 'http://localhost/api/staff/orders', 'http://localhost')).toBe(true)
    expect(isSessionExpired(401, '/api/till/orders?slug=choco', 'http://localhost')).toBe(true)
  })
  it('ignores the sign-in call itself, other statuses and other sites', () => {
    expect(isSessionExpired(401, '/api/b/choco/session', 'http://localhost')).toBe(false)
    expect(isSessionExpired(403, '/api/staff/orders', 'http://localhost')).toBe(false)
    expect(isSessionExpired(401, 'https://elsewhere.example/api/x', 'http://localhost')).toBe(false)
  })
  it('sends staff to their own sign-in page and back to where they were', () => {
    expect(signInPath('choco', '/choco/waiter')).toBe('/choco/staff?next=%2Fchoco%2Fwaiter')
    expect(safeNextPath('choco', '/choco/till')).toBe('/choco/till')
    expect(safeNextPath('choco', '/morabba3-9/till')).toBeNull()
    expect(safeNextPath('choco', 'https://evil.example/choco/till')).toBeNull()
    expect(safeNextPath('choco', '//evil.example/choco')).toBeNull()
    expect(safeNextPath('choco', null)).toBeNull()
  })
  it('redirects once on a 401, and passes every answer through unchanged', async () => {
    const responses = [new Response('{}', { status: 200 }), new Response('{}', { status: 401 }), new Response('{}', { status: 401 })]
    const target = {
      fetch: vi.fn<(input: unknown, init?: unknown) => Promise<Response>>(async () => responses.shift()!),
      location: { origin: 'http://localhost', pathname: '/choco/waiter', assign: vi.fn() },
    }
    const uninstall = installUnauthorizedRedirect('choco', target as never)
    expect((await target.fetch('/api/staff/me/today?slug=choco')).status).toBe(200)
    expect((await target.fetch('/api/staff/orders', { method: 'POST' })).status).toBe(401)
    expect((await target.fetch('/api/staff/orders', { method: 'POST' })).status).toBe(401)
    expect(target.location.assign).toHaveBeenCalledTimes(1)
    expect(target.location.assign).toHaveBeenCalledWith('/choco/staff?next=%2Fchoco%2Fwaiter')
    uninstall()
  })
})
