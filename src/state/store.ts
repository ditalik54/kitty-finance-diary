import { create } from 'zustand'
import type { AppData, Category, Debt, IncomeExpenseTx, PlannedExpense, SalaryType, Settings, Transaction } from '../domain/types'
import { buildSalaryTx } from '../domain/salary'
import { buildPlannedPayment } from '../domain/planned'
import { ADDED_CATEGORY_IDS, defaultCategories, defaultSettings, LEGACY_CATEGORY_NAMES } from '../domain/defaults'
import { validateChange } from '../domain/ledger'
import { demoData } from '../domain/demo'
import { applyOps, type Op, type StorageAdapter } from '../storage/adapter'
import { openStorage } from '../storage/indexeddb'
import { cloudPull, cloudPush, cloudMeta, type CloudMeta } from '../storage/cloud'
import { fetchNbpRates } from '../lib/rates'

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error' | 'conflict'

interface State {
  ready: boolean
  loadError: string | null
  storageKind: StorageAdapter['kind'] | null
  data: AppData
  sync: { status: SyncStatus; message: string; lastSyncedAt: number | null; remote: CloudMeta | null }
  live: { status: 'idle' | 'loading' | 'ok' | 'error'; message: string; checkedAt: number | null }
  /** Until when changes are allowed without the PIN (only matters when a PIN is set). */
  unlockedUntil: number
  /** The last user change, so it can be undone from the toast. */
  undo: { ops: Op[]; at: number } | null
}

interface Actions {
  init(adapter?: StorageAdapter): Promise<void>
  saveTransaction(tx: Transaction): Promise<void>
  deleteTransaction(id: string): Promise<void>
  saveDebt(debt: Debt): Promise<void>
  deleteDebt(id: string): Promise<void>
  saveCategory(c: Category): Promise<void>
  deleteCategory(id: string): Promise<void>
  updateSettings(patch: Partial<Settings>): Promise<void>
  restore(data: AppData): Promise<void>
  eraseAll(): Promise<void>
  loadDemo(): Promise<void>
  exitDemo(): Promise<void>
  enableSync(choice?: 'push' | 'pull'): Promise<void>
  disableSync(): Promise<void>
  syncNow(): Promise<void>
  refreshRates(): Promise<void>
  recordSalary(type: SalaryType): Promise<IncomeExpenseTx>
  savePlanned(p: PlannedExpense): Promise<void>
  deletePlanned(id: string): Promise<void>
  /** Pays a planned expense now: an ordinary expense from its wallet, linked to the plan. */
  payPlanned(id: string): Promise<IncomeExpenseTx>
  /** Reverts the most recent change (if it is still recent and nothing depends on it). */
  undoLast(): Promise<void>
  /** Opens the lock for a while; returns false on a wrong PIN. */
  unlock(pin: string): Promise<boolean>
  setPin(pin: string): Promise<void>
  /** Turns the lock off without the PIN (after a deliberate "forgot PIN" confirmation). */
  resetPin(): Promise<void>
  /** Asks for the PIN if the lock is closed; throws if the user backs out. */
  ensureUnlocked(): Promise<void>
  /** Saves several records in one step (a split scanned purchase) and keeps the document picture. */
  saveScanned(txs: Transaction[], doc?: { id: string; dataUrl: string }): Promise<void>
  loadScanDoc(id: string): Promise<string | undefined>
  dismissDuplicate(key: string): Promise<void>
  dismissedDuplicates(): Promise<Set<string>>
}

export const UNLOCK_MS = 5 * 60_000
/** Registered by the UI: asks for the PIN and resolves true once unlocked. */
let unlockPrompt: (() => Promise<boolean>) | null = null
export const setUnlockPrompt = (fn: (() => Promise<boolean>) | null) => { unlockPrompt = fn }

export async function hashPin(pin: string, salt: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Who recorded a salary: the signed-in cloud account when there is one, otherwise this device. */
export const currentUserId = () => cloudUserId || deviceId
let cloudUserId = ''
export const setCloudUserId = (id: string) => { cloudUserId = id }

const emptyData = (): AppData => ({ transactions: [], debts: [], planned: [], categories: defaultCategories(), settings: defaultSettings() })

let adapter: StorageAdapter | null = null
let deviceId = ''
let pushTimer: ReturnType<typeof setTimeout> | null = null
let pushing: Promise<void> | null = null
/** Serialises every write so two quick saves can never interleave. */
let queue: Promise<unknown> = Promise.resolve()
const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

export const useStore = create<State & Actions>((set, get) => {
  /** Validates, persists, then publishes the new state. Persistence happens first, so the UI never shows unsaved data. */
  const locked = () => !!get().data.settings.lock?.hash && Date.now() > get().unlockedUntil

  /** Lets a change through only when the PIN lock is off or open. */
  const guard = async () => {
    if (!locked()) return
    const ok = unlockPrompt ? await unlockPrompt() : false
    if (!ok || locked()) throw new Error('Зміни заблоковано PIN-кодом.')
  }

  const inverseOf = (before: AppData, ops: Op[]): Op[] =>
    ops
      .map((op): Op => {
        if (op.store === 'settings') return { type: 'put', store: 'settings', value: before.settings }
        const id = op.type === 'put' ? (op.value as { id: string }).id : op.id
        const prev = (before[op.store] as { id: string }[]).find((r) => r.id === id)
        return prev ? { type: 'put', store: op.store, value: prev as never } : { type: 'delete', store: op.store, id }
      })
      .reverse()

  /** Validates, persists, then publishes the new state. Persistence happens first, so the UI never shows unsaved data. */
  const commit = async (ops: Op[], opts: { validate?: boolean; touch?: boolean; system?: boolean; undoable?: boolean } = {}) => {
    if (!opts.system) await guard()
    return serial(async () => {
      if (!adapter) throw new Error('Сховище ще не готове.')
      const before = get().data
      const after = applyOps(before, ops)
      if (opts.validate !== false) {
        const err = validateChange(before, after)
        if (err) throw new Error(err)
      }
      await adapter.commit(ops)
      set({ data: after })
      if (!opts.system) {
        if (after.settings.lock?.hash) set({ unlockedUntil: Date.now() + UNLOCK_MS })
        if (opts.undoable !== false) set({ undo: { ops: inverseOf(before, ops), at: Date.now() } })
      }
      if (opts.touch !== false) schedulePush()
    })
  }

  const schedulePush = () => {
    if (!get().data.settings.cloudSync) return
    void adapter?.setMeta('dirty', true)
    if (pushTimer) clearTimeout(pushTimer)
    pushTimer = setTimeout(() => void get().syncNow(), 1500)
  }

  const setSync = (patch: Partial<State['sync']>) => set({ sync: { ...get().sync, ...patch } })

  const normalise = (loaded: Partial<AppData> | null): AppData => {
    const base = emptyData()
    if (!loaded) return base
    return {
      transactions: loaded.transactions ?? [],
      debts: loaded.debts ?? [],
      planned: loaded.planned ?? [],
      categories: loaded.categories?.length
        ? loaded.categories.map((c) => ({ ...c, name: LEGACY_CATEGORY_NAMES[`${c.id}|${c.name}`] ?? c.name }))
        : base.categories,
      settings: { ...base.settings, ...(loaded.settings ?? {}), rates: { ...base.settings.rates, ...(loaded.settings?.rates ?? {}) } },
    }
  }

  return {
    ready: false,
    loadError: null,
    storageKind: null,
    data: emptyData(),
    sync: { status: 'off', message: '', lastSyncedAt: null, remote: null },
    live: { status: 'idle', message: '', checkedAt: null },
    unlockedUntil: 0,
    undo: null,

    async undoLast() {
      const u = get().undo
      if (!u) throw new Error('Немає що скасовувати.')
      set({ undo: null })
      await commit(u.ops, { undoable: false })
    },

    async unlock(pin) {
      const { salt, hash } = get().data.settings.lock
      if (!hash) return true
      if ((await hashPin(pin, salt)) !== hash) return false
      set({ unlockedUntil: Date.now() + UNLOCK_MS })
      return true
    },

    async setPin(pin) {
      if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN має містити 4–6 цифр.')
      const salt = crypto.randomUUID()
      await commit([{ type: 'put', store: 'settings', value: { ...get().data.settings, lock: { salt, hash: await hashPin(pin, salt) }, updatedAt: Date.now() } }], { validate: false, undoable: false })
    },

    ensureUnlocked: () => guard(),

    async saveScanned(txs, doc) {
      const now = Date.now()
      await commit(txs.map((t) => ({ type: 'put' as const, store: 'transactions' as const, value: { ...t, updatedAt: now } })))
      if (doc && adapter) await adapter.setMeta(`doc:${doc.id}`, doc.dataUrl)
    },

    loadScanDoc: async (id) => (adapter ? adapter.getMeta<string>(`doc:${id}`) : undefined),

    async dismissDuplicate(key) {
      if (!adapter) return
      const list = (await adapter.getMeta<string[]>('dupDismissed')) ?? []
      if (!list.includes(key)) await adapter.setMeta('dupDismissed', [...list, key].slice(-500))
    },

    dismissedDuplicates: async () => new Set(adapter ? ((await adapter.getMeta<string[]>('dupDismissed')) ?? []) : []),

    resetPin: () =>
      commit([{ type: 'put', store: 'settings', value: { ...get().data.settings, lock: { salt: '', hash: '' }, updatedAt: Date.now() } }], { validate: false, system: true }),

    async init(custom) {
      try {
        adapter = custom ?? (await openStorage())
        const loaded = await adapter.load()
        const data = normalise(loaded)
        if (!loaded) await adapter.replaceAll(data) // first run: persist defaults (categories, settings)
        else if (!(await adapter.getMeta<boolean>('cats-v2'))) {
          // Add categories introduced later (once, so a deliberately deleted one stays deleted).
          const add = defaultCategories().filter((c) => ADDED_CATEGORY_IDS.includes(c.id) && !data.categories.some((x) => x.id === c.id))
          if (add.length) {
            await adapter.commit(add.map((c) => ({ type: 'put' as const, store: 'categories' as const, value: c })))
            data.categories = [...data.categories, ...add]
          }
        }
        await adapter.setMeta('cats-v2', true)
        deviceId = (await adapter.getMeta<string>('deviceId')) ?? ''
        if (!deviceId) {
          deviceId = crypto.randomUUID()
          await adapter.setMeta('deviceId', deviceId)
        }
        const lastSyncedAt = (await adapter.getMeta<number>('lastSyncedAt')) ?? null
        set({ ready: true, data, storageKind: adapter.kind, sync: { ...get().sync, status: data.settings.cloudSync ? 'idle' : 'off', lastSyncedAt } })
        if (data.settings.cloudSync) void get().syncNow()
      } catch (e) {
        set({ ready: true, loadError: e instanceof Error ? e.message : 'Не вдалося відкрити сховище' })
      }
    },

    async recordSalary(type) {
      await guard()
      const tx = buildSalaryTx(get().data, type, currentUserId(), crypto.randomUUID())
      await commit([{ type: 'put', store: 'transactions', value: tx }])
      return tx
    },

    savePlanned: (p) => commit([{ type: 'put', store: 'planned', value: { ...p, updatedAt: Date.now() } }]),

    // Payments already made stay in history as ordinary expenses.
    deletePlanned: (id) => commit([{ type: 'delete', store: 'planned', id }]),

    async payPlanned(id) {
      await guard()
      const p = get().data.planned.find((x) => x.id === id)
      if (!p) throw new Error('Заплановану витрату не знайдено.')
      const tx = buildPlannedPayment(get().data, p, crypto.randomUUID())
      await commit([{ type: 'put', store: 'transactions', value: tx }])
      return tx
    },

    saveTransaction: (tx) => commit([{ type: 'put', store: 'transactions', value: { ...tx, updatedAt: Date.now() } }]),

    deleteTransaction: (id) => commit([{ type: 'delete', store: 'transactions', id }]),

    saveDebt: (debt) => commit([{ type: 'put', store: 'debts', value: { ...debt, updatedAt: Date.now() } }]),

    deleteDebt(id) {
      // A debt and all of its repayments go together, so wallets stay consistent.
      const payments = get().data.transactions.filter((t) => t.kind === 'debt_payment' && t.debtId === id)
      return commit([...payments.map((p) => ({ type: 'delete' as const, store: 'transactions' as const, id: p.id })), { type: 'delete', store: 'debts', id }])
    },

    saveCategory: (c) => commit([{ type: 'put', store: 'categories', value: c }], { validate: false }),

    deleteCategory(id) {
      const { data } = get()
      const cat = data.categories.find((c) => c.id === id)
      if (!cat) return Promise.resolve()
      if (cat.isFallback) return Promise.reject(new Error(`"${cat.name}" — резервна категорія, її не можна видалити.`))
      const fallback = data.categories.find((c) => c.type === cat.type && c.isFallback) ?? data.categories.find((c) => c.type === cat.type && c.id !== id)
      if (!fallback) return Promise.reject(new Error('Залиште хоча б одну категорію кожного типу.'))
      const ops: Op[] = []
      for (const t of data.transactions) {
        if ((t.kind === 'income' || t.kind === 'expense') && t.categoryId === id) ops.push({ type: 'put', store: 'transactions', value: { ...t, categoryId: fallback.id } })
      }
      for (const d of data.debts) {
        if (d.origin.type === 'pnl' && d.origin.categoryId === id) ops.push({ type: 'put', store: 'debts', value: { ...d, origin: { ...d.origin, categoryId: fallback.id } } })
      }
      ops.push({ type: 'delete', store: 'categories', id })
      return commit(ops, { validate: false })
    },

    updateSettings: (patch) =>
      commit([{ type: 'put', store: 'settings', value: { ...get().data.settings, ...patch, updatedAt: Date.now() } }], { validate: false }),

    restore: async (incoming) => {
      await guard()
      set({ undo: null })
      return serial(async () => {
        if (!adapter) throw new Error('Сховище ще не готове.')
        const keep = get().data.settings
        const data = normalise(incoming)
        data.settings.cloudSync = keep.cloudSync
        data.settings.lock = keep.lock // a backup never brings in an unknown PIN
        await adapter.replaceAll(data)
        set({ data })
        schedulePush()
      })
    },

    eraseAll: async () => {
      await guard()
      set({ undo: null })
      return serial(async () => {
        if (!adapter) throw new Error('Сховище ще не готове.')
        const keep = get().data.settings
        const data = emptyData()
        data.settings = { ...data.settings, theme: keep.theme, cloudSync: keep.cloudSync, avatar: keep.avatar, lock: keep.lock, bigAmount: keep.bigAmount }
        await adapter.replaceAll(data)
        set({ data })
        schedulePush()
      })
    },

    async loadDemo() {
      const { data } = get()
      if (data.transactions.length || data.debts.length) throw new Error('Демо-дані можна завантажити лише в порожній щоденник.')
      const demo = demoData()
      demo.settings.theme = data.settings.theme
      demo.settings.avatar = data.settings.avatar
      await get().restore(demo)
    },

    async exitDemo() {
      await get().eraseAll()
    },

    async enableSync(choice) {
      setSync({ status: 'syncing', message: 'Підключення…' })
      try {
        const remote = await cloudMeta()
        if (remote && !choice) {
          setSync({ status: 'conflict', message: 'Хмарна копія вже існує.', remote })
          return
        }
        await commit([{ type: 'put', store: 'settings', value: { ...get().data.settings, cloudSync: true } }], { validate: false, touch: false, system: true })
        if (choice === 'pull') {
          const pulled = await cloudPull()
          if (pulled) await applyRemote(pulled.data, pulled.meta)
        } else {
          await pushNow()
        }
      } catch (e) {
        setSync({ status: 'error', message: e instanceof Error ? e.message : 'Не вдалося синхронізувати' })
      }
    },

    async disableSync() {
      await commit([{ type: 'put', store: 'settings', value: { ...get().data.settings, cloudSync: false } }], { validate: false, touch: false, system: true })
      setSync({ status: 'off', message: '' })
    },

    async refreshRates() {
      if (get().live.status === 'loading') return
      set({ live: { ...get().live, status: 'loading', message: 'Оновлення курсів…' } })
      try {
        const r = await fetchNbpRates()
        const s = get().data.settings
        if (s.rates.USD !== r.USD || s.rates.EUR !== r.EUR || s.ratesDate !== r.date) {
          await commit([{ type: 'put', store: 'settings', value: { ...get().data.settings, rates: { USD: r.USD, EUR: r.EUR }, ratesDate: r.date, updatedAt: Date.now() } }], { validate: false, system: true })
        }
        set({ live: { status: 'ok', message: '', checkedAt: Date.now() } })
      } catch {
        set({ live: { status: 'error', message: 'Не вдалося отримати курси НБП. Перевірте інтернет; поки що використовуються останні збережені курси.', checkedAt: Date.now() } })
      }
    },

    async syncNow() {
      if (!get().data.settings.cloudSync || !adapter) return
      if (pushing) return pushing
      pushing = (async () => {
        try {
          setSync({ status: 'syncing', message: 'Синхронізація…' })
          const remote = await cloudMeta()
          const last = (await adapter!.getMeta<number>('lastSyncedAt')) ?? 0
          const dirty = (await adapter!.getMeta<boolean>('dirty')) ?? false
          if (remote && remote.updatedAt > last && remote.deviceId !== deviceId) {
            if (dirty) {
              setSync({ status: 'conflict', message: 'І на цьому пристрої, і в хмарі є нові зміни.', remote })
              return
            }
            const pulled = await cloudPull()
            if (pulled) await applyRemote(pulled.data, pulled.meta)
            return
          }
          if (dirty || !remote) await pushNow()
          else setSync({ status: 'idle', message: 'Актуально' })
        } catch (e) {
          setSync({ status: 'error', message: e instanceof Error ? e.message : 'Не вдалося синхронізувати' })
        } finally {
          pushing = null
        }
      })()
      return pushing
    },
  }

  async function pushNow() {
    const meta = await cloudPush(get().data, deviceId)
    await adapter!.setMeta('lastSyncedAt', meta.updatedAt)
    await adapter!.setMeta('dirty', false)
    setSync({ status: 'idle', message: 'Актуально', lastSyncedAt: meta.updatedAt, remote: meta })
  }

  async function applyRemote(remote: AppData, meta: CloudMeta) {
    await serial(async () => {
      const data = normalise(remote)
      data.settings.cloudSync = true
      await adapter!.replaceAll(data)
      await adapter!.setMeta('lastSyncedAt', meta.updatedAt)
      await adapter!.setMeta('dirty', false)
      set({ data })
    })
    setSync({ status: 'idle', message: 'Актуально', lastSyncedAt: meta.updatedAt, remote: meta })
  }
})

/** Test helper: lets unit tests reset module state. */
export const __resetStoreForTests = () => {
  adapter = null
  queue = Promise.resolve()
}
