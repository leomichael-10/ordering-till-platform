import { describe, it, expect } from 'vitest'
import { DELETE } from '../src/app/api/session/route'
import { SESSION_COOKIE_NAME } from '../src/lib/session'

describe('DELETE /api/session', () => {
  it('clears the session cookie', async () => {
    const response = await DELETE()
    expect(response.status).toBe(200)
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`)
    expect(setCookie.toLowerCase()).toMatch(/max-age=0|expires=/)
  })
})
