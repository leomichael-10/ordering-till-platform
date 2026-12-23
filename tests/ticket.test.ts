import { describe, it, expect } from 'vitest'
import { ticketPollingDone } from '../src/lib/ticket'

describe('ticketPollingDone (E1)', () => {
  it('keeps polling while the order is placed', () => {
    expect(ticketPollingDone({ status: 'PLACED', collectedAt: null })).toBe(false)
  })
  it('keeps polling after Paid until the drinks are handed over', () => {
    expect(ticketPollingDone({ status: 'PAID', collectedAt: null })).toBe(false)
    expect(ticketPollingDone({ status: 'PAID' })).toBe(false)
  })
  it('stops once the drinks are collected', () => {
    expect(ticketPollingDone({ status: 'PAID', collectedAt: '2026-12-23T10:00:00Z' })).toBe(true)
  })
  it('stops when the order is cancelled', () => {
    expect(ticketPollingDone({ status: 'CANCELLED', collectedAt: null })).toBe(true)
  })
})
