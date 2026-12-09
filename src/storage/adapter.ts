import type { AppData, Category, Debt, PlannedExpense, Settings, Transaction } from '../domain/types'

/**
 * Persistence boundary. The app only talks to this interface, so a cloud
 * backend (with authentication) can be added later without touching the UI.
 */
export type StoreName = 'transactions' | 'debts' | 'categories' | 'settings' | 'planned'

export type StoreRecord = {
  transactions: Transaction
  debts: Debt
  categories: Category
  settings: Settings
  planned: PlannedExpense
}

export type Op =
  | { type: 'put'; store: StoreName; value: StoreRecord[StoreName] }
  | { type: 'delete'; store: StoreName; id: string }

export interface StorageAdapter {
  readonly kind: 'indexeddb' | 'localstorage' | 'memory'
  /** Returns null when nothing has been saved yet. */
  load(): Promise<Partial<AppData> | null>
  /** Applies all operations atomically. */
  commit(ops: Op[]): Promise<void>
  /** Replaces every record (used by restore / erase). */
  replaceAll(data: AppData): Promise<void>
  getMeta<T>(key: string): Promise<T | undefined>
  setMeta(key: string, value: unknown): Promise<void>
}

export function applyOps(data: AppData, ops: Op[]): AppData {
  const next: AppData = { ...data, transactions: [...data.transactions], debts: [...data.debts], categories: [...data.categories], planned: [...(data.planned ?? [])] }
  for (const op of ops) {
    if (op.store === 'settings') {
      if (op.type === 'put') next.settings = op.value as Settings
      continue
    }
    const list = next[op.store] as { id: string }[]
    const idx = list.findIndex((r) => r.id === (op.type === 'put' ? (op.value as { id: string }).id : op.id))
    if (op.type === 'put') {
      if (idx >= 0) list[idx] = op.value as { id: string }
      else list.push(op.value as { id: string })
    } else if (idx >= 0) {
      list.splice(idx, 1)
    }
  }
  return next
}
