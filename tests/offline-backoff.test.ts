import { describe, expect, it } from 'vitest'
import { backoffDelayMs } from '../src/lib/offline/backoff'

describe('backoffDelayMs', () => {
  it('waits the base interval with no prior failures', () => {
    expect(backoffDelayMs(0)).toBe(5000)
  })

  it('doubles the wait after each consecutive failure', () => {
    expect(backoffDelayMs(1)).toBe(10000)
    expect(backoffDelayMs(2)).toBe(20000)
    expect(backoffDelayMs(3)).toBe(40000)
  })

  it('caps the wait so it never grows unbounded', () => {
    expect(backoffDelayMs(20)).toBe(5 * 60 * 1000)
  })
})
