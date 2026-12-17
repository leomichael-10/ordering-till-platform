import type { StaffRole } from './session'

export const ROLE_LABELS: Record<StaffRole, string> = {
  OWNER: 'Owner (setup)',
  CASHIER: 'Cashier',
  WAITER: 'Waiter',
}

/** Where each role lands after signing in or changing its password. Safe to import in client code. */
export function homePathFor(slug: string, role: StaffRole): string {
  if (role === 'OWNER') return `/${slug}/admin`
  if (role === 'WAITER') return `/${slug}/waiter`
  return `/${slug}/till`
}
