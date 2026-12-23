// A business's own accent colour (F2), used on the customer menu, cart and ticket. Text that
// sits on it, or that is drawn in it, is always worked out to meet WCAG AA (4.5:1).

const LIGHT_BACKGROUNDS = ['#fbf7f2', '#ffffff']
const DARK_BACKGROUNDS = ['#0c0a09', '#1c1917']
const AA = 4.5

/** '#abc' or '#aabbcc' (any case) to '#aabbcc'; anything else is undefined. */
export function parseAccentColor(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(input)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase()
  return /^#[0-9a-f]{6}$/i.test(input) ? input.toLowerCase() : undefined
}

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Black or white, whichever reads better on the colour. Either way it is at least 4.58:1. */
export function readableTextOn(hex: string): '#000000' | '#ffffff' {
  return contrastRatio(hex, '#000000') >= contrastRatio(hex, '#ffffff') ? '#000000' : '#ffffff'
}

/** Mixes the colour toward `target` just far enough to read on every background given. */
function readableOn(hex: string, backgrounds: string[], target: [number, number, number]): string {
  const start = channels(hex)
  for (let step = 0; step <= 20; step++) {
    const t = step / 20
    const mixed = toHex(start.map((c, i) => c + (target[i] - c) * t) as [number, number, number])
    if (backgrounds.every((bg) => contrastRatio(mixed, bg) >= AA)) return mixed
  }
  return toHex(target)
}

/**
 * CSS custom properties for an element with class "brand". No accent: {} (the default look).
 * --brand-strong-light/dark are the accent as text on light and dark pages.
 */
export function accentVars(hex: string | null | undefined): Record<string, string> {
  const accent = parseAccentColor(hex)
  if (!accent) return {}
  return {
    '--accent': accent,
    '--accent-fg': readableTextOn(accent),
    '--brand-strong-light': readableOn(accent, LIGHT_BACKGROUNDS, [0, 0, 0]),
    '--brand-strong-dark': readableOn(accent, DARK_BACKGROUNDS, [255, 255, 255]),
  }
}
