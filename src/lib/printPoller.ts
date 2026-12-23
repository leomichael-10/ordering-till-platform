/**
 * The till's automatic-print loop (C8). Polls never overlap. Nothing is marked "done" until the
 * server answers a claim: a claim that failed (no answer) is retried on the next poll with the
 * same claim key, so if the server did claim it and only the answer was lost, the retry still
 * gets print:true. A claim that succeeds is always handed to onClaimed, even if printing was
 * turned off while it was in flight, so a claimed ticket is never dropped.
 */
export function createPrintPoller<T extends { id: string }>(deps: {
  fetchQueue: () => Promise<T[]>
  claim: (orderId: string, claimKey: string) => Promise<boolean>
  onClaimed: (order: T) => void
  newKey?: () => string
}) {
  const newKey = deps.newKey ?? (() => crypto.randomUUID())
  const pendingKeys = new Map<string, string>()
  let running = false

  async function poll(isEnabled: () => boolean): Promise<void> {
    if (running) return
    running = true
    try {
      const orders = await deps.fetchQueue()
      for (const order of orders) {
        if (!isEnabled()) break
        const key = pendingKeys.get(order.id) ?? newKey()
        pendingKeys.set(order.id, key)
        let print: boolean
        try {
          print = await deps.claim(order.id, key)
        } catch {
          continue
        }
        pendingKeys.delete(order.id)
        if (print) deps.onClaimed(order)
      }
    } catch {
      // Offline: the orders stay unprinted on the server and come back on the next poll.
    } finally {
      running = false
    }
  }

  return { poll }
}
