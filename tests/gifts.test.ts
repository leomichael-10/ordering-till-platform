import { describe, expect, it } from 'vitest'
import { giftConditionMet, giftOfferFor, giftState, linesWithGift, normalizePhone, readHeldGifts } from '../src/lib/gifts'

const done = { slug: 'choco', status: 'PAID', collectedAt: '2026-12-24T15:00:00Z' }

describe('earning a gift', () => {
  it('needs more than 100 EGP, not exactly 100', () => {
    expect(giftState({ ...done, totalCents: 10_000 })).toBe('none')
    expect(giftState({ ...done, totalCents: 10_001 })).toBe('ready')
  })
  it('waits for the order to be paid and handed over', () => {
    expect(giftState({ ...done, totalCents: 20_000, collectedAt: null })).toBe('later')
    expect(giftState({ ...done, totalCents: 20_000, status: 'PLACED', collectedAt: null })).toBe('later')
    expect(giftState({ ...done, totalCents: 20_000, status: 'CANCELLED' })).toBe('none')
  })
  it('is only for the businesses in the offer', () => {
    expect(giftState({ ...done, slug: 'someone-else', totalCents: 20_000 })).toBe('none')
    expect(giftOfferFor('constructor')).toBeNull()
  })
})

describe('what the new order needs', () => {
  const wings = giftOfferFor('morabba3-9')!
  it('wings need a triple smash burger that is paid for', () => {
    expect(giftConditionMet(wings, [{ nameSnapshot: 'برجر سماش - تربل', isGift: false }])).toBe(true)
    expect(giftConditionMet(wings, [{ nameSnapshot: 'برجر سماش - دبل', isGift: false }])).toBe(false)
    expect(giftConditionMet(wings, [{ nameSnapshot: 'برجر سماش - تربل', isGift: true }])).toBe(false)
  })
  it('the wheel needs nothing', () => {
    expect(giftConditionMet(giftOfferFor('logma-hilwa')!, [])).toBe(true)
  })
})

describe('phone numbers', () => {
  it('accepts Egyptian and foreign numbers, in Arabic digits too', () => {
    expect(normalizePhone('010 1234 5678')).toBe('+201012345678')
    expect(normalizePhone('٠١٠١٢٣٤٥٦٧٨')).toBe('+201012345678')
    expect(normalizePhone('+20 101 234 5678')).toBe('+201012345678')
    expect(normalizePhone('00249 912 345 678')).toBe('+249912345678')
    expect(normalizePhone('0912345678')).toBe('0912345678')
  })
  it('refuses what is not a number', () => {
    for (const bad of ['', '12345', 'my phone', '+', '1234567890123456']) expect(normalizePhone(bad)).toBeNull()
  })
})

describe('putting the free item on the order', () => {
  const burger = { id: 'l1', menuItemId: 'burger', qty: 1, isGift: false }
  it('adds it when it is not there', () => {
    expect(linesWithGift([burger], 'wings')).toEqual([{ lineId: 'l1', qty: 1, isGift: false }, { menuItemId: 'wings', qty: 1, isGift: true }])
  })
  it('makes the one the customer already chose free, and only one of several', () => {
    expect(linesWithGift([{ id: 'l2', menuItemId: 'wings', qty: 1, isGift: false }], 'wings')).toEqual([{ lineId: 'l2', qty: 1, isGift: true }])
    expect(linesWithGift([{ id: 'l2', menuItemId: 'wings', qty: 3, isGift: false }], 'wings')).toEqual([
      { lineId: 'l2', qty: 2, isGift: false }, { copyOf: 'l2', qty: 1, isGift: true },
    ])
  })
})

it('ignores damaged storage', () => {
  expect(readHeldGifts('not json')).toEqual([])
  expect(readHeldGifts('{"a":1}')).toEqual([])
  expect(readHeldGifts('["a",3,"b"]')).toEqual(['a', 'b'])
})
