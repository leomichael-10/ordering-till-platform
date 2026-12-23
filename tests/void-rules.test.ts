import { describe, it, expect } from 'vitest'
import { voidReasonRequired, canSubmitVoid } from '../src/lib/voidRules'

describe('void reason rules (C10)', () => {
  it('requires a reason only for a paid order', () => {
    expect(voidReasonRequired('PAID')).toBe(true)
    expect(voidReasonRequired('PLACED')).toBe(false)
  })
  it('lets the dialog submit an unpaid void with no reason, but not a paid one', () => {
    expect(canSubmitVoid('PLACED', '')).toBe(true)
    expect(canSubmitVoid('PAID', '   ')).toBe(false)
    expect(canSubmitVoid('PAID', 'Wrong drink')).toBe(true)
    expect(canSubmitVoid('PAID', 'x'.repeat(501))).toBe(false)
  })
})
