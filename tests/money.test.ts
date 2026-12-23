import { describe, it, expect } from 'vitest'
import { egpToCents, centsToEgp, parseMoneyToCents, changeDue } from '../src/lib/money'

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

describe('changeDue (C11)', () => {
  it('shows the change to give back', () => {
    expect(changeDue(4500, '100')).toEqual({ kind: 'change', cents: 5500 })
    expect(changeDue(4550, '50')).toEqual({ kind: 'change', cents: 450 })
  })
  it('says exact when no change is due', () => {
    expect(changeDue(4500, '45')).toEqual({ kind: 'change', cents: 0 })
  })
  it('says how much is missing', () => {
    expect(changeDue(4500, '40')).toEqual({ kind: 'short', cents: 500 })
  })
  it('shows nothing until an amount is typed', () => {
    expect(changeDue(4500, '')).toBeNull()
    expect(changeDue(4500, 'abc')).toBeNull()
  })
})
