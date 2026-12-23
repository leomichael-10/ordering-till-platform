import { describe, it, expect } from 'vitest'
import { egpToCents, centsToEgp, parseMoneyToCents } from '../src/lib/money'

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

describe('parseMoneyToCents (D2, C11)', () => {
  it('reads what a cashier types', () => {
    expect(parseMoneyToCents('450')).toBe(45000)
    expect(parseMoneyToCents('45.5')).toBe(4550)
    expect(parseMoneyToCents(' 45.50 ')).toBe(4550)
    expect(parseMoneyToCents('1,250')).toBe(125000)
    expect(parseMoneyToCents('0')).toBe(0)
  })
  it('refuses anything that is not an amount', () => {
    for (const text of ['', 'abc', '-5', '4.555', '1e3', '45..5']) expect(parseMoneyToCents(text)).toBeNull()
  })
})
