// A read-only copy of the last server answer for a given key (the menu, today's own orders,
// ...), kept so a staff screen can open and show something while offline. Never treated as
// live: callers show its `savedAt` time so staff know it may be stale, instead of presenting
// it as a fresh server answer.

import { hasIndexedDb, STORES, withStore } from './db'

export type Snapshot<T> = { key: string; data: T; savedAt: string }

export async function saveSnapshot<T>(key: string, data: T): Promise<void> {
  if (!hasIndexedDb()) return
  const snapshot: Snapshot<T> = { key, data, savedAt: new Date().toISOString() }
  await withStore(STORES.snapshots, 'readwrite', (store) => store.put(snapshot))
}

export async function loadSnapshot<T>(key: string): Promise<Snapshot<T> | null> {
  if (!hasIndexedDb()) return null
  const snapshot = await withStore<Snapshot<T> | undefined>(STORES.snapshots, 'readonly', (store) => store.get(key))
  return snapshot ?? null
}
