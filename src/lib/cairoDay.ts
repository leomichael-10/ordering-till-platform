export const BUSINESS_TIME_ZONE = 'Africa/Cairo'

function offsetMinutes(at: Date, timeZone: string): number {
  // "GMT+02:00" / "GMT+03:00" / "GMT" — Egypt switches between +2 and +3 with daylight saving.
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name)
  if (!match) return 0
  const minutes = Number(match[2]) * 60 + Number(match[3])
  return match[1] === '-' ? -minutes : minutes
}

/**
 * The calendar day in Cairo that contains `at`, as a UTC half-open range [start, end).
 * Per-staff "today" figures (and a future daily target) are counted on this range.
 */
export function cairoDayRange(at: Date = new Date(), timeZone: string = BUSINESS_TIME_ZONE): { start: Date; end: Date; label: string } {
  const label = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  const [year, month, day] = label.split('-').map(Number)
  const midnightUtcGuess = Date.UTC(year, month - 1, day)
  const start = new Date(midnightUtcGuess - offsetMinutes(new Date(midnightUtcGuess), timeZone) * 60_000)
  const nextGuess = Date.UTC(year, month - 1, day + 1)
  const end = new Date(nextGuess - offsetMinutes(new Date(nextGuess), timeZone) * 60_000)
  return { start, end, label }
}
