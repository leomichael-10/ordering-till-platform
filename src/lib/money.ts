/** Converts a decimal EGP amount (what an owner types, e.g. 45.5) to integer piastres. */
export function egpToCents(egp: number): number {
  return Math.round(egp * 100)
}

/** Converts integer piastres to the decimal EGP amount an owner would type back, e.g. 45.5. */
export function centsToEgp(cents: number): number {
  return cents / 100
}
