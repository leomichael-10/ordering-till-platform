import { describe, expect, it } from 'vitest'
import { businessManifest, openPathFor, rememberedScreen } from '../src/lib/businessApp'

const choco = { name: 'Choco', slug: 'choco', accentColor: null }
const logma = { name: 'لقمة حلوة', slug: 'logma-hilwa', accentColor: '#112233' }

describe('one installable app per business', () => {
  it('gives each business its own identity, start page and scope', () => {
    const [a, b] = [businessManifest(choco), businessManifest(logma)]
    expect(a).toMatchObject({ id: '/choco/open', start_url: '/choco/open', scope: '/choco/', name: 'Choco' })
    expect(b).toMatchObject({ id: '/logma-hilwa/open', start_url: '/logma-hilwa/open', scope: '/logma-hilwa/', name: 'لقمة حلوة', theme_color: '#112233' })
    expect(a.start_url.startsWith(a.scope)).toBe(true)
  })

  it('reopens the remembered screen only for a role that may use it', () => {
    expect(openPathFor('choco', 'CASHIER', '/choco/till/kitchen')).toBe('/choco/till/kitchen')
    expect(openPathFor('choco', 'WAITER', '/choco/till/kitchen')).toBe('/choco/waiter')
    expect(openPathFor('choco', 'CASHIER', '/choco/waiter')).toBe('/choco/till')
    expect(openPathFor('choco', 'OWNER', null)).toBe('/choco/admin')
  })

  it('never follows a stored path outside the business or its order screens', () => {
    for (const path of ['/morabba3-9/till', '//evil.example', 'https://evil.example', '/choco/till/close', '']) {
      expect(rememberedScreen('choco', path)).toBeNull()
    }
  })
})
