const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/

/**
 * Turns what the cashier scanned or typed into a token or a short code. Accepts the full
 * ticket URL from the QR (camera or a USB scanner that types it), a bare token, a code like
 * "CH-4K7P", or the code without its prefix ("4K7P").
 */
export function parseLookupQuery(raw: string, codePrefix: string): { token: string } | { code: string } | null {
  const text = raw.trim()
  if (!text) return null
  const fromUrl = /\/o\/([A-Za-z0-9_-]+)/.exec(text)
  if (fromUrl) return { token: fromUrl[1] }
  if (TOKEN_PATTERN.test(text)) return { token: text }
  const compact = text.toUpperCase().replace(/\s+/g, '')
  if (!/^[A-Z0-9-]{3,12}$/.test(compact)) return null
  return { code: compact.includes('-') ? compact : `${codePrefix}-${compact}` }
}
