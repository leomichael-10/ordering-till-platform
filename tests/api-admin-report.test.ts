import { describe, it, expect } from 'vitest'
import { GET } from '../src/app/api/admin/report/route'
import { createSessionToken } from '../src/lib/session'
import { prisma } from '../src/lib/prisma'

async function ownerCookie(slug: string) {
  const account = await prisma.account.findUniqueOrThrow({ where: { slug } })
  const owner = await prisma.user.findFirstOrThrow({ where: { accountId: account.id, role: 'OWNER' } })
  const cookie = await createSessionToken({ userId: owner.id, accountId: account.id, role: 'OWNER', mustChangePassword: false })
  return { account, owner, cookie }
}

function withCookie(url: string, cookie: string) {
  return new Request(url, { headers: { cookie: `session=${cookie}` } })
}

describe('GET /api/admin/report', () => {
  it("defaults to today's figures for the signed-in account", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/report?slug=choco', cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.period).toBe('today')
    expect(typeof body.day).toBe('string')
    expect(typeof body.stats.ordersPaid).toBe('number')
    expect(typeof body.stats.salesCents).toBe('number')
    expect(Array.isArray(body.stats.staff)).toBe(true)
  })

  it('reports the current event when asked', async () => {
    const { account, cookie } = await ownerCookie('choco')
    const currentEvent = await prisma.event.findFirstOrThrow({ where: { accountId: account.id, isCurrent: true } })
    const response = await GET(withCookie('http://localhost/api/admin/report?slug=choco&period=event', cookie))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.period).toBe('event')
    expect(body.currentEvent.id).toBe(currentEvent.id)
  })

  it('returns 403 for a cashier', async () => {
    const choco = await prisma.account.findUniqueOrThrow({ where: { slug: 'choco' } })
    const cashier = await prisma.user.findFirstOrThrow({ where: { accountId: choco.id, role: 'CASHIER' } })
    const cookie = await createSessionToken({ userId: cashier.id, accountId: choco.id, role: 'CASHIER', mustChangePassword: false })
    const response = await GET(withCookie('http://localhost/api/admin/report?slug=choco', cookie))
    expect(response.status).toBe(403)
  })

  it("returns 404 when the slug doesn't match the signed-in account", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/report?slug=morabba3-9', cookie))
    expect(response.status).toBe(404)
  })

  it("never mixes another account's staff into this one's figures", async () => {
    const { cookie } = await ownerCookie('choco')
    const response = await GET(withCookie('http://localhost/api/admin/report?slug=choco', cookie))
    const body = await response.json()
    const usernames = body.stats.staff.map((row: { username: string }) => row.username)
    expect(usernames).not.toContain('ahmed')
    expect(usernames).not.toContain('mona')
  })
})
