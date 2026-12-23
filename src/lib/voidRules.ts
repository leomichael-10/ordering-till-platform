/** C10: the same rule the void route enforces, for the dialog. */
export const MAX_VOID_REASON = 500

export function voidReasonRequired(status: string): boolean {
  return status === 'PAID'
}

export function canSubmitVoid(status: string, reason: string): boolean {
  const trimmed = reason.trim()
  if (trimmed.length > MAX_VOID_REASON) return false
  return !voidReasonRequired(status) || trimmed.length > 0
}
