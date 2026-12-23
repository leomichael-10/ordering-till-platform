import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadSnapshot, saveSnapshot } from '../src/lib/offline/snapshot'

describe('offline snapshots (last known server data, for opening the app offline)', () => {
  beforeEach(async () => {
    // Each test uses its own unique key, so no cleanup is needed between them.
  })

  it('returns null for a key that was never saved', async () => {
    await expect(loadSnapshot('menu:nonexistent-slug')).resolves.toBeNull()
  })

  it('saves a snapshot and loads it back with a savedAt timestamp', async () => {
    const data = { businessName: 'Choco', currency: 'EGP', orderingOpen: true, items: [{ id: '1', name: 'Latte' }] }
    await saveSnapshot('menu:choco', data)
    const loaded = await loadSnapshot<typeof data>('menu:choco')
    expect(loaded?.data).toEqual(data)
    expect(typeof loaded?.savedAt).toBe('string')
    expect(new Date(loaded!.savedAt).toString()).not.toBe('Invalid Date')
  })

  it('saving under the same key again replaces the previous snapshot', async () => {
    await saveSnapshot('menu:replace-test', { items: [1] })
    await saveSnapshot('menu:replace-test', { items: [1, 2] })
    const loaded = await loadSnapshot<{ items: number[] }>('menu:replace-test')
    expect(loaded?.data.items).toEqual([1, 2])
  })

  it('keeps snapshots under different keys independent', async () => {
    await saveSnapshot('menu:choco-2', { who: 'choco' })
    await saveSnapshot('menu:morabba3-9', { who: 'morabba3-9' })
    expect((await loadSnapshot<{ who: string }>('menu:choco-2'))?.data).toEqual({ who: 'choco' })
    expect((await loadSnapshot<{ who: string }>('menu:morabba3-9'))?.data).toEqual({ who: 'morabba3-9' })
  })
})
