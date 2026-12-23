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

/** D1: a business day starts at 5:00 Cairo unless the owner sets another hour. */
export const DEFAULT_DAY_START_HOUR = 5

function wallClock(at: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(at)
      .map((part) => [part.type, part.value])
  )
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day), hour: Number(parts.hour) }
}

function wallTimeToUtc(year: number, month: number, day: number, hour: number, timeZone: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour)
  return new Date(guess - offsetMinutes(new Date(guess), timeZone) * 60_000)
}

/**
 * The business day that contains `at` (D1): from `startHour` Cairo time to the same hour the next
 * day, as a UTC half-open range [start, end). Labelled with the date it started on, so 02:00 on the
 * 23rd belongs to the 22nd when the day starts at 5:00.
 */
export function businessDayRange(
  at: Date = new Date(),
  startHour: number = DEFAULT_DAY_START_HOUR,
  timeZone: string = BUSINESS_TIME_ZONE
): { start: Date; end: Date; label: string } {
  const now = wallClock(at, timeZone)
  const dayOffset = now.hour < startHour ? -1 : 0
  const startDay = new Date(Date.UTC(now.year, now.month - 1, now.day + dayOffset))
  const [y, m, d] = [startDay.getUTCFullYear(), startDay.getUTCMonth() + 1, startDay.getUTCDate()]
  const start = wallTimeToUtc(y, m, d, startHour, timeZone)
  const end = wallTimeToUtc(y, m, d + 1, startHour, timeZone)
  const label = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return { start, end, label }
}

/** The business day that started on `label` ("YYYY-MM-DD"), or null if it is not a real date. */
export function dayRangeForLabel(
  label: string,
  startHour: number = DEFAULT_DAY_START_HOUR,
  timeZone: string = BUSINESS_TIME_ZONE
): { start: Date; end: Date; label: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(label)
  if (!match) return null
  const [y, m, d] = match.slice(1).map(Number)
  const check = new Date(Date.UTC(y, m - 1, d))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null
  return { start: wallTimeToUtc(y, m, d, startHour, timeZone), end: wallTimeToUtc(y, m, d + 1, startHour, timeZone), label }
}

/** The business day of an account right now (or at `at`), using the owner's start hour. */
export async function accountBusinessDay(accountId: string, at: Date = new Date()) {
  const { prisma } = await import('./prisma')
  const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId }, select: { dayStartHour: true } })
  return businessDayRange(at, account.dayStartHour)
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
