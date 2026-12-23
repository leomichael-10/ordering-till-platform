/** Converts a decimal EGP amount (what an owner types, e.g. 45.5) to integer piastres. */
export function egpToCents(egp: number): number {
  return Math.round(egp * 100)
}

/** Converts integer piastres to the decimal EGP amount an owner would type back, e.g. 45.5. */
export function centsToEgp(cents: number): number {
  return cents / 100
}

/** What a cashier typed ("450", "45.50", "1,250") as piastres; null if it is not an amount. */
export function parseMoneyToCents(text: string): number | null {
  const clean = text.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const [whole, fraction = ''] = clean.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

/** C11: the change for cash received; shown only, never stored. */
export function changeDue(totalCents: number, receivedText: string): { kind: 'change' | 'short'; cents: number } | null {
  const received = parseMoneyToCents(receivedText)
  if (received === null) return null
  return received >= totalCents ? { kind: 'change', cents: received - totalCents } : { kind: 'short', cents: totalCents - received }
}
