import { describe, expect, it } from 'vitest'
import { generateDeviceCode } from '../src/lib/offline/deviceCode'

describe('generateDeviceCode', () => {
  it('generates a code of the requested length, using only the order-code alphabet', () => {
    const code = generateDeviceCode(4)
    expect(code).toHaveLength(4)
    expect(code).toMatch(/^[0-9BCDFGHJKMNPQRSTVWXYZ]+$/)
  })

  it('defaults to length 4', () => {
    expect(generateDeviceCode()).toHaveLength(4)
  })

  it('is not the same every time', () => {
    const codes = new Set(Array.from({ length: 20 }, () => generateDeviceCode()))
    expect(codes.size).toBeGreaterThan(1)
  })
})
