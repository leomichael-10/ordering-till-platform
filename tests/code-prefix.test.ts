import { describe, it, expect } from 'vitest'
import { defaultCodePrefix } from '../src/lib/codePrefix'

describe('defaultCodePrefix', () => {
  it('takes the first two letters of the slug, uppercased', () => {
    expect(defaultCodePrefix('choco')).toBe('CH')
  })
  it('skips digits and hyphens', () => {
    expect(defaultCodePrefix('morabba3-9')).toBe('MO')
  })
  it('pads with X when the slug has fewer than two letters', () => {
    expect(defaultCodePrefix('9')).toBe('XX')
    expect(defaultCodePrefix('a9')).toBe('AX')
  })
})
