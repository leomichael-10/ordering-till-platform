import { describe, it, expect } from 'vitest'
import { isValidSlugFormat } from '../src/lib/signupSlug'

describe('isValidSlugFormat', () => {
  it('accepts lowercase letters, digits and hyphens', () => {
    expect(isValidSlugFormat('choco-2')).toBe(true)
  })

  it('rejects uppercase letters, spaces and other punctuation', () => {
    expect(isValidSlugFormat('Choco')).toBe(false)
    expect(isValidSlugFormat('choco cafe')).toBe(false)
    expect(isValidSlugFormat("choco's")).toBe(false)
  })

  it('rejects reserved slugs', () => {
    expect(isValidSlugFormat('admin')).toBe(false)
    expect(isValidSlugFormat('api')).toBe(false)
    expect(isValidSlugFormat('staff')).toBe(false)
  })
})
