// Shared IndexedDB handle for every offline store (the order queue, and read-only snapshots
// of server data kept for opening the app with no connection). One database, one version, one
// upgrade handler, so stores never fight over conflicting `indexedDB.open` calls.

export const DB_NAME = 'casheir-offline'
export const DB_VERSION = 3
export const STORES = {
  pendingOrders: 'pendingOrders',
  snapshots: 'snapshots',
  pendingCollects: 'pendingCollects',
  pendingTillActions: 'pendingTillActions',
} as const

export function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORES.pendingOrders)) {
        db.createObjectStore(STORES.pendingOrders, { keyPath: 'idempotencyKey' })
      }
      if (!db.objectStoreNames.contains(STORES.snapshots)) {
        db.createObjectStore(STORES.snapshots, { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains(STORES.pendingCollects)) {
        db.createObjectStore(STORES.pendingCollects, { keyPath: 'orderId' })
      }
      if (!db.objectStoreNames.contains(STORES.pendingTillActions)) {
        // A compound key, since the same order can have both a pay and a hand-over queued
        // at once (both done offline before either one syncs) — a plain orderId key would
        // let the second overwrite the first.
        db.createObjectStore(STORES.pendingTillActions, { keyPath: ['orderId', 'action'] })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode)
      const request = run(tx.objectStore(storeName))
      request.onerror = () => reject(request.error)
      tx.oncomplete = () => resolve(request.result)
      tx.onerror = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
