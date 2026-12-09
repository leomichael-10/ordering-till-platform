import { describe, it, expect } from 'vitest'
import { generateOrderToken, generateCodeSuffix, CODE_ALPHABET } from '../src/lib/orderIdentity'

describe('generateOrderToken', () => {
  it('returns a 22-character base64url string', () => {
    const token = generateOrderToken()
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('returns a different value on each call', () => {
    expect(generateOrderToken()).not.toBe(generateOrderToken())
  })
})

describe('generateCodeSuffix', () => {
  it('defaults to 4 characters, all drawn from CODE_ALPHABET', () => {
    const suffix = generateCodeSuffix()
    expect(suffix).toHaveLength(4)
    expect(suffix.split('').every((char) => CODE_ALPHABET.includes(char))).toBe(true)
  })

  it('never contains a vowel or I, L, O, U', () => {
    const suffix = generateCodeSuffix(200)
    expect(suffix).not.toMatch(/[AEIOULU]/)
  })
})
