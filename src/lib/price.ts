/** Integer piastres to "45 EGP" or "45.50 EGP" (F1). Display only: money is never parsed back from this. */
export function formatPrice(cents: number, currency: string): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const pounds = Math.floor(abs / 100)
  const piastres = abs % 100
  const amount = piastres === 0 ? `${pounds}` : `${pounds}.${String(piastres).padStart(2, '0')}`
  return `${sign}${amount} ${currency}`
}
