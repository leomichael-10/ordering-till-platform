/** C1: a change on one device (phone or laptop) must show on the other within this time. */
export const MAX_SYNC_DELAY_MS = 5000
/** How often the till reloads its lists. Leaves room for a slow answer inside MAX_SYNC_DELAY_MS. */
export const LIST_POLL_MS = 3000
/** How often the printing laptop asks for new tickets. */
export const PRINT_POLL_MS = 3000
