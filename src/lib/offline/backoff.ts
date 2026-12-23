const BASE_MS = 5000
const MAX_MS = 5 * 60 * 1000

/** How long to wait before the next automatic send, after this many consecutive network failures. */
export function backoffDelayMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return BASE_MS
  return Math.min(BASE_MS * 2 ** consecutiveFailures, MAX_MS)
}
