import { describe, it, expect } from 'vitest'
import { ticketPollingDone, ticketSteps, ticketUrl } from '../src/lib/ticket'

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

describe('ticketUrl (E2)', () => {
  it("uses the current site's address first", () => {
    expect(ticketUrl('abc', { origin: 'https://preview.example.app', baseUrl: 'https://ordering.example.com' })).toBe('https://preview.example.app/o/abc')
  })
  it('falls back to the configured address on the server', () => {
    expect(ticketUrl('abc', { origin: undefined, baseUrl: 'https://ordering.example.com/' })).toBe('https://ordering.example.com/o/abc')
  })
  it('is a relative link when neither is known', () => {
    expect(ticketUrl('abc', { origin: undefined, baseUrl: undefined })).toBe('/o/abc')
  })
})

describe('ticketSteps (F3)', () => {
  const states = (order: { status: string; collectedAt?: string | null }) => ticketSteps(order).map((step) => `${step.label}:${step.state}`)

  it('a new order is Ordered, waiting to be Paid', () => {
    expect(states({ status: 'PLACED' })).toEqual(['Ordered:done', 'Paid:current', 'Collected:todo'])
    expect(states({ status: 'CLAIMED' })).toEqual(['Ordered:done', 'Paid:current', 'Collected:todo'])
  })
  it('a paid order is waiting to be Collected', () => {
    expect(states({ status: 'PAID' })).toEqual(['Ordered:done', 'Paid:done', 'Collected:current'])
  })
  it('a handed-over order has every step done', () => {
    expect(states({ status: 'PAID', collectedAt: '2026-12-23T10:00:00Z' })).toEqual(['Ordered:done', 'Paid:done', 'Collected:done'])
  })
  it('a cancelled order has no steps', () => {
    expect(ticketSteps({ status: 'CANCELLED' })).toEqual([])
  })
})
