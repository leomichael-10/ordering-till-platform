import { describe, it, expect, vi } from 'vitest'
import { createPrintPoller } from '../src/lib/printPoller'

type Order = { id: string }

function setup(orders: Order[][], claim: (id: string, key: string) => Promise<boolean>) {
  const claimed: string[] = []
  let call = 0
  const fetchQueue = vi.fn(async () => orders[Math.min(call++, orders.length - 1)])
  const poller = createPrintPoller<Order>({ fetchQueue, claim, onClaimed: (order) => claimed.push(order.id) })
  return { poller, claimed, fetchQueue }
}

describe('createPrintPoller (C8)', () => {
  it('tries a failed claim again on the next poll, with the same claim key', async () => {
    const keys: string[] = []
    let attempt = 0
    const { poller, claimed } = setup([[{ id: 'a' }]], async (_id, key) => {
      keys.push(key)
      if (attempt++ === 0) throw new Error('network')
      return true
    })
    await poller.poll(() => true)
    expect(claimed).toEqual([])
    await poller.poll(() => true)
    expect(claimed).toEqual(['a'])
    expect(keys[0]).toBe(keys[1])
  })

  it('never runs two polls at once', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { poller, fetchQueue } = setup([[{ id: 'a' }]], async () => {
      await gate
      return true
    })
    const first = poller.poll(() => true)
    await poller.poll(() => true)
    release()
    await first
    expect(fetchQueue).toHaveBeenCalledTimes(1)
  })

  it('keeps a ticket whose claim succeeded even if printing was turned off meanwhile, and claims nothing more', async () => {
    let enabled = true
    const claims: string[] = []
    const { poller, claimed } = setup([[{ id: 'a' }, { id: 'b' }]], async (id) => {
      claims.push(id)
      enabled = false
      return true
    })
    await poller.poll(() => enabled)
    expect(claimed).toEqual(['a'])
    expect(claims).toEqual(['a'])
  })

  it('claims the same order again when it comes back for a reprint', async () => {
    const { poller, claimed } = setup([[{ id: 'a' }], [], [{ id: 'a' }]], async () => true)
    await poller.poll(() => true)
    await poller.poll(() => true)
    await poller.poll(() => true)
    expect(claimed).toEqual(['a', 'a'])
  })

  it('does not print an order another till already claimed', async () => {
    const { poller, claimed } = setup([[{ id: 'a' }]], async () => false)
    await poller.poll(() => true)
    expect(claimed).toEqual([])
  })
})
