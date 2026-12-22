import { describe, it, expect } from 'vitest'
import { slugify } from '../src/lib/slugify'

describe('slugify', () => {
  it('lowercases and keeps letters, digits and hyphens', () => {
    expect(slugify('Choco')).toBe('choco')
  })

  it('replaces spaces and punctuation with hyphens', () => {
    expect(slugify("Morabba3's 9 Cafe!")).toBe('morabba3-s-9-cafe')
  })

  it('collapses runs of non-matching characters into one hyphen', () => {
    expect(slugify('A   B---C')).toBe('a-b-c')
  })

  it('trims leading and trailing hyphens', () => {
    expect(slugify('  -Choco-  ')).toBe('choco')
  })

  it('returns an empty string for a name with no latin letters or digits, e.g. written in Arabic', () => {
    expect(slugify('مربى')).toBe('')
  })
})
