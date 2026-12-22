import { describe, it, expect } from 'vitest'
import { egpToCents, centsToEgp } from '../src/lib/money'

describe('egpToCents', () => {
  it('converts a whole EGP amount to piastres', () => {
    expect(egpToCents(45)).toBe(4500)
  })

  it('converts a fractional EGP amount to piastres', () => {
    expect(egpToCents(45.5)).toBe(4550)
  })

  it('rounds to the nearest piastre', () => {
    expect(egpToCents(45.999)).toBe(4600)
  })

  it('converts zero', () => {
    expect(egpToCents(0)).toBe(0)
  })
})

describe('centsToEgp', () => {
  it('converts piastres back to a whole EGP amount', () => {
    expect(centsToEgp(4500)).toBe(45)
  })

  it('converts piastres back to a fractional EGP amount', () => {
    expect(centsToEgp(4550)).toBe(45.5)
  })

  it('round-trips with egpToCents', () => {
    expect(egpToCents(centsToEgp(4599))).toBe(4599)
  })
})
