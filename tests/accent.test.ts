import { describe, expect, it } from 'vitest'
import { accentVars, contrastRatio, parseAccentColor, readableTextOn } from '../src/lib/accent'

const PAGE = '#fbf7f2'
const SURFACE = '#ffffff'
const DARK_PAGE = '#0c0a09'
const DARK_SURFACE = '#1c1917'

describe('accent colour (F2)', () => {
  it('accepts #rgb and #rrggbb, lower-cased; refuses anything else', () => {
    expect(parseAccentColor('#0A7')).toBe('#00aa77')
    expect(parseAccentColor('#B45309')).toBe('#b45309')
    expect(parseAccentColor('red')).toBeUndefined()
    expect(parseAccentColor('#12345')).toBeUndefined()
    expect(parseAccentColor('url(x)')).toBeUndefined()
    expect(parseAccentColor(42)).toBeUndefined()
  })

  it('works out contrast like WCAG', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })

  it('picks black or white text, whichever reads better', () => {
    expect(readableTextOn('#fde047')).toBe('#000000') // yellow
    expect(readableTextOn('#1e3a8a')).toBe('#ffffff') // navy
  })

  it('every accent gives AA text: on the button, and as text on the page', () => {
    const samples = ['#fde047', '#ffffff', '#000000', '#22c55e', '#06b6d4', '#b45309', '#ec4899', '#808080', '#7f7f7f', '#ff0000']
    for (const hex of samples) {
      const vars = accentVars(hex)
      expect(contrastRatio(vars['--accent'], vars['--accent-fg']), `${hex} button`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(vars['--brand-strong-light'], PAGE), `${hex} strong on page`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(vars['--brand-strong-light'], SURFACE), `${hex} strong on card`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(vars['--brand-strong-dark'], DARK_PAGE), `${hex} strong on dark page`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(vars['--brand-strong-dark'], DARK_SURFACE), `${hex} strong on dark card`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('no accent means the default look', () => {
    expect(accentVars(null)).toEqual({})
  })
})
