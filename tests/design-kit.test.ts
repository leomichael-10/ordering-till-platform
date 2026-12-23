import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { formatPrice } from '../src/lib/price'
import { badgeClass, buttonClass, inputClass } from '../src/components/ui/styles'

describe('formatPrice (F1)', () => {
  it('drops .00 for whole pounds', () => {
    expect(formatPrice(4500, 'EGP')).toBe('45 EGP')
    expect(formatPrice(0, 'EGP')).toBe('0 EGP')
  })
  it('keeps two decimals otherwise', () => {
    expect(formatPrice(4550, 'EGP')).toBe('45.50 EGP')
    expect(formatPrice(4505, 'EGP')).toBe('45.05 EGP')
  })
  it('handles negatives and large amounts without separators', () => {
    expect(formatPrice(-1250, 'EGP')).toBe('-12.50 EGP')
    expect(formatPrice(123456700, 'EGP')).toBe('1234567 EGP')
  })
})

describe('design kit rules (F1)', () => {
  it('every button size is a 48px tap target', () => {
    for (const variant of ['primary', 'secondary', 'danger', 'ghost'] as const) {
      for (const size of ['md', 'lg'] as const) {
        expect(buttonClass({ variant, size })).toContain('min-h-12')
      }
    }
  })
  it('inputs use 16px text so phones do not zoom', () => {
    expect(inputClass()).toContain('text-base')
    expect(inputClass()).toContain('min-h-12')
  })
  it('badges say status in words and colour', () => {
    expect(badgeClass('success')).not.toBe(badgeClass('danger'))
  })
})

// Names typed by people may be Arabic or English: each element that shows one as text gets
// dir="auto". Template strings (${x.name}) and props (name={x.name}) are not rendered text.
const NAME_EXPR = /(?<![$=])\{(?:[\w.?]+\.(?:name|displayName|nameSnapshot|eventName|businessName|accountName|category|categoryName)|businessName|accountName|displayName|eventName)\}/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry)
    if (statSync(full).isDirectory()) return sourceFiles(full)
    return full.endsWith('.tsx') ? [full] : []
  })
}

describe('names get dir="auto" (F1)', () => {
  it('every JSX line that renders a name has dir="auto"', () => {
    const missing: string[] = []
    for (const file of sourceFiles('src')) {
      if (file.includes(`${path.sep}app${path.sep}admin${path.sep}`)) continue // platform admin is left alone
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (NAME_EXPR.test(line) && !line.includes('dir="auto"') && !line.includes('<option')) {
          missing.push(`${file}:${index + 1}`)
        }
      })
    }
    expect(missing).toEqual([])
  })
})
