import { openDB, type IDBPDatabase } from 'idb'
import type { AppData } from '../domain/types'
import { applyOps, type Op, type StorageAdapter, type StoreName } from './adapter'

const DB_NAME = 'kitty-finance-diary'
const VERSION = 2
const STORES: StoreName[] = ['transactions', 'debts', 'categories', 'settings', 'planned']

export class IndexedDbAdapter implements StorageAdapter {
  readonly kind = 'indexeddb' as const
  private db: IDBPDatabase
  private constructor(db: IDBPDatabase) {
    this.db = db
  }

  static async open(name = DB_NAME): Promise<IndexedDbAdapter> {
    if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available')
    const db = await openDB(name, VERSION, {
      upgrade(db) {
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' })
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
      },
    })
    // A read proves the database really works (some private modes open but fail later).
    await db.count('settings')
    return new IndexedDbAdapter(db)
  }

  async load(): Promise<Partial<AppData> | null> {
    const tx = this.db.transaction(STORES, 'readonly')
    const [transactions, debts, categories, settings, planned] = await Promise.all([
      tx.objectStore('transactions').getAll(),
      tx.objectStore('debts').getAll(),
      tx.objectStore('categories').getAll(),
      tx.objectStore('settings').get('settings'),
      tx.objectStore('planned').getAll(),
    ])
    await tx.done
    if (!settings && !transactions.length && !debts.length && !categories.length && !planned.length) return null
    return { transactions, debts, categories, settings, planned }
  }

  async commit(ops: Op[]): Promise<void> {
    if (!ops.length) return
    const stores = [...new Set(ops.map((o) => o.store))]
    const tx = this.db.transaction(stores, 'readwrite')
    for (const op of ops) {
      const st = tx.objectStore(op.store)
      if (op.type === 'put') void st.put(op.value)
      else void st.delete(op.id)
    }
    await tx.done
  }

  async replaceAll(data: AppData): Promise<void> {
    const tx = this.db.transaction(STORES, 'readwrite')
    for (const s of STORES) void tx.objectStore(s).clear()
    for (const t of data.transactions) void tx.objectStore('transactions').put(t)
    for (const d of data.debts) void tx.objectStore('debts').put(d)
    for (const c of data.categories) void tx.objectStore('categories').put(c)
    for (const p of data.planned ?? []) void tx.objectStore('planned').put(p)
    void tx.objectStore('settings').put(data.settings)
    await tx.done
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.db.get('meta', key)) as T | undefined
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.db.put('meta', value, key)
  }
}

const LS_KEY = 'kitty-finance-diary:data'
const LS_META = 'kitty-finance-diary:meta'

/** Fallback when IndexedDB is blocked. Same contract, whole-state JSON. */
export class LocalStorageAdapter implements StorageAdapter {
  readonly kind = 'localstorage' as const

  static open(): LocalStorageAdapter {
    const probe = '__kitty_probe__'
    localStorage.setItem(probe, '1')
    localStorage.removeItem(probe)
    return new LocalStorageAdapter()
  }

  private read(): AppData | null {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? (JSON.parse(raw) as AppData) : null
  }

  async load() {
    return this.read()
  }

  async commit(ops: Op[]) {
    const cur = this.read() ?? ({ transactions: [], debts: [], categories: [], planned: [], settings: undefined } as unknown as AppData)
    localStorage.setItem(LS_KEY, JSON.stringify(applyOps(cur, ops)))
  }

  async replaceAll(data: AppData) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
  }

  async getMeta<T>(key: string) {
    const m = JSON.parse(localStorage.getItem(LS_META) ?? '{}') as Record<string, unknown>
    return m[key] as T | undefined
  }

  async setMeta(key: string, value: unknown) {
    const m = JSON.parse(localStorage.getItem(LS_META) ?? '{}') as Record<string, unknown>
    m[key] = value
    localStorage.setItem(LS_META, JSON.stringify(m))
  }
}

/** Last resort: keeps data only for this visit. The UI warns loudly when this is used. */
export class MemoryAdapter implements StorageAdapter {
  readonly kind = 'memory' as const
  private data: AppData | null = null
  private meta: Record<string, unknown> = {}
  async load() {
    return this.data
  }
  async commit(ops: Op[]) {
    const cur = this.data ?? ({ transactions: [], debts: [], categories: [], planned: [], settings: undefined } as unknown as AppData)
    this.data = applyOps(cur, ops)
  }
  async replaceAll(data: AppData) {
    this.data = structuredClone(data)
  }
  async getMeta<T>(key: string) {
    return this.meta[key] as T | undefined
  }
  async setMeta(key: string, value: unknown) {
    this.meta[key] = value
  }
}

export async function openStorage(): Promise<StorageAdapter> {
  try {
    const a = await IndexedDbAdapter.open()
    try {
      await navigator.storage?.persist?.()
    } catch {
      /* best effort */
    }
    return a
  } catch {
    try {
      return LocalStorageAdapter.open()
    } catch {
      return new MemoryAdapter()
    }
  }
}
