import { describe, expect, it } from 'vitest'
import {
  MIN_PASSWORD_LENGTH,
  needsEnglishLink,
  nextSlugState,
  passwordProblem,
  signupErrorMessage,
  siteAddressPrefix,
} from '../src/lib/signupForm'

describe('signup form (E5)', () => {
  it('shows the real site address, not yourapp.com', () => {
    expect(siteAddressPrefix('https://ordering-till-platform.vercel.app')).toBe('ordering-till-platform.vercel.app/')
    expect(siteAddressPrefix('http://localhost:3100/')).toBe('localhost:3100/')
    expect(siteAddressPrefix('')).toBe('/')
  })

  it('says "That link is taken" on a 409', () => {
    expect(signupErrorMessage(409, null)).toBe('That link is taken. Choose another one.')
    expect(signupErrorMessage(401, null)).toBe('Invalid invite code.')
    expect(signupErrorMessage(429, null)).toBe('Too many attempts. Please wait a bit and try again.')
    expect(signupErrorMessage(400, { error: 'Password must be at least 8 characters' })).toBe('Password must be at least 8 characters')
    expect(signupErrorMessage(500, null)).toBe('Could not create your account.')
  })

  it('checks the 8-character rule before sending', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8)
    expect(passwordProblem('1234567')).toBe('Use at least 8 characters.')
    expect(passwordProblem('12345678')).toBeNull()
  })

  it('asks for an English link when the name is only Arabic', () => {
    expect(needsEnglishLink('مربع', '')).toBe(true)
    expect(needsEnglishLink('مربع', 'morabba')).toBe(false)
    expect(needsEnglishLink('Choco', '')).toBe(false)
    expect(needsEnglishLink('', '')).toBe(false)
  })

  it('fills the link from the name until the owner edits it', () => {
    expect(nextSlugState('Choco Bar', { slug: '', touched: false })).toEqual({ slug: 'choco-bar', touched: false })
    expect(nextSlugState('Choco Bar', { slug: 'mine', touched: true })).toEqual({ slug: 'mine', touched: true })
  })

  it('clears the link when the name is cleared, even after an edit', () => {
    expect(nextSlugState('', { slug: 'choco', touched: false })).toEqual({ slug: '', touched: false })
    expect(nextSlugState('  ', { slug: 'mine', touched: true })).toEqual({ slug: '', touched: false })
  })

  it('leaves the link empty for an Arabic-only name', () => {
    expect(nextSlugState('مربع', { slug: '', touched: false })).toEqual({ slug: '', touched: false })
  })
})
