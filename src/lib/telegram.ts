/* Telegram link for Kitty: talks to the kitty-bot server function. The bot token lives only on the server;
   this device holds its own random account secret and sends it with each call. Nothing here ever blocks
   saving: Telegram work runs after a change is stored, and failures are retried later. */

import type { AppData, Transaction } from '../domain/types'
import { makeBackup } from '../domain/backup'
import { computeBalances } from '../domain/ledger'
import { debtOverview, settingsPlnRates } from '../domain/reports'
import { KIND_LABELS } from '../domain/defaults'
import { SALARY_LABELS } from '../domain/salary'
import type { Summary } from '../../supabase/functions/kitty-bot/stats'

export const API_URL: string = import.meta.env.VITE_KITTY_API_URL ?? ''
const API_KEY: string = import.meta.env.VITE_KITTY_API_KEY ?? ''
export const serverReady = () => !!API_URL && !!API_KEY

const ACC_KEY = 'kitty-tg-account'
const STATE_KEY = 'kitty-tg-state'
const PENDING_KEY = 'kitty-tg-pending'

export interface TgStatus {
  linked: boolean
  name: string | null
  linkedAt: string | null
  autoBackup: boolean
  autoMessages: boolean
  dailyStats: boolean
  dailyTime: string
  tz: string
  lastBackupAt: string | null
  lastSyncAt: string | null
  pending: number
  lastError: string | null
  botReady: boolean
}

type Account = { accountId: string; secret: string }
const readJson = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T } catch { return null } }
export const account = () => readJson<Account>(ACC_KEY)
export const cachedStatus = () => readJson<TgStatus>(STATE_KEY)
const remember = (s: TgStatus) => { localStorage.setItem(STATE_KEY, JSON.stringify(s)); return s }

async function call<T>(action: string, body: Record<string, unknown> = {}, acc: Account | null = account()): Promise<T> {
  if (!serverReady()) throw new Error('Сервер Telegram ще не налаштовано.')
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: API_KEY,
      Authorization: `Bearer ${API_KEY}`,
      ...(acc ? { 'X-Kitty-Account': acc.accountId, 'X-Kitty-Secret': acc.secret } : {}),
    },
    body: JSON.stringify({ action, ...body }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error ?? `Сервер відповів ${res.status}`)
  return j as T
}

async function ensureAccount(): Promise<Account> {
  const have = account()
  if (have) return have
  const acc = await call<Account>('register', {}, null)
  localStorage.setItem(ACC_KEY, JSON.stringify(acc))
  return acc
}

export const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Warsaw'

export async function fetchStatus(): Promise<TgStatus | null> {
  if (!account()) return null
  return remember(await call<TgStatus>('status'))
}
export async function startLink(): Promise<{ url: string; expiresInMin: number }> {
  await ensureAccount()
  await call('settings', { tz: tz() })
  return call('link_start')
}
export const saveTgSettings = async (patch: Partial<Pick<TgStatus, 'autoBackup' | 'autoMessages' | 'dailyStats' | 'dailyTime'>>) =>
  remember(await call<TgStatus>('settings', { ...patch, tz: tz() }))
export const unlink = async () => { localStorage.removeItem(PENDING_KEY); return remember(await call<TgStatus>('unlink')) }
export const sendTest = () => call('test')
export const sendStats = async (data: AppData) => { await push(data, { notes: [] }); return remember(await call<TgStatus>('stats')) }
export const latestBackup = () => call<{ filename: string; created_at: string; content: unknown }>('latest_backup')

// ---------- what gets sent ----------

const ZONE_STAMP = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}

/** Balances and open debts, per person and currency, from the same data as the backup. */
export function buildSummary(data: AppData): Summary {
  const b = computeBalances(data)
  const rates = settingsPlnRates(data.settings)
  const ov = debtOverview(data, rates)
  const lines = (dir: 'iOwe' | 'owedToMe') =>
    ov.people.flatMap((p) => (Object.entries(p[dir]) as [Summary['iOwe'][number]['currency'], { toFixed(n: number): string; isZero(): boolean }][])
      .filter(([, v]) => !v.isZero())
      .map(([currency, v]) => ({ person: p.person, currency, amount: v.toFixed(2) })))
  return {
    balances: { PLN: b.PLN.toFixed(2), EUR: b.EUR.toFixed(2), USD: b.USD.toFixed(2) },
    iOwe: lines('iOwe'),
    owedToMe: lines('owedToMe'),
    rates: { EUR: Number(data.settings.rates.EUR), USD: Number(data.settings.rates.USD), date: data.settings.ratesDate },
  }
}

/** The JSON backup: the app's normal backup format (restorable in Settings), plus its creation time. The PIN hash is left out. */
export function buildBackup(data: AppData, now = new Date()) {
  const { lock: _lock, ...settings } = data.settings
  void _lock
  return {
    file: { ...makeBackup({ ...data, settings: settings as AppData['settings'] }), createdAt: now.toISOString(), createdAtLocal: now.toString(), timeZone: tz() },
    filename: `kitty-backup-${ZONE_STAMP(now)}.json`,
  }
}

const amt = (v: string) => Number(v).toFixed(2)
const SYM = { PLN: 'zł', EUR: '€', USD: '$' } as const

function describeTx(t: Transaction, data: AppData): string {
  const cat = (id: string) => data.categories.find((c) => c.id === id)?.name ?? ''
  switch (t.kind) {
    case 'income':
    case 'expense':
      if (t.salary) return `${SALARY_LABELS[t.salary.type]}: ${amt(t.amount)} ${SYM[t.currency]}`
      return `${t.kind === 'income' ? 'Дохід' : 'Витрата'}: ${amt(t.amount)} ${SYM[t.currency]}${cat(t.categoryId) ? ` — ${cat(t.categoryId)}` : ''}`
    case 'exchange':
      return `Обмін: ${amt(t.fromAmount)} ${SYM[t.fromCurrency]} → ${amt(t.toAmount)} ${SYM[t.toCurrency]}`
    case 'debt_payment': {
      const d = data.debts.find((x) => x.id === t.debtId)
      return `Погашення боргу${d ? ` (${d.person})` : ''}: ${amt(t.debtAmount)} ${d ? SYM[d.currency] : ''}`.trim()
    }
    case 'deposit':
    case 'withdrawal':
      return `${KIND_LABELS[t.kind]}: ${amt(t.amount)} ${SYM[t.currency]}`
    case 'adjustment':
      return `Коригування ${t.currency}: ${amt(t.delta)} ${SYM[t.currency]}`
  }
}

/** Plain-text lines for what changed between two states. */
export function describeChanges(before: AppData, after: AppData): string[] {
  const out: string[] = []
  const prevTx = new Map(before.transactions.map((t) => [t.id, t]))
  const nextTx = new Map(after.transactions.map((t) => [t.id, t]))
  for (const t of after.transactions) {
    const p = prevTx.get(t.id)
    if (!p) out.push(describeTx(t, after))
    else if (p.updatedAt !== t.updatedAt) out.push(`Змінено. ${describeTx(t, after)}`)
  }
  for (const t of before.transactions) if (!nextTx.has(t.id)) out.push(`Видалено. ${describeTx(t, before)}`)
  const prevDebt = new Map(before.debts.map((d) => [d.id, d]))
  const nextDebt = new Map(after.debts.map((d) => [d.id, d]))
  const debtLine = (d: AppData['debts'][number]) => `${d.direction === 'i_owe' ? 'Я винен' : 'Мені винні'}: ${d.person} — ${amt(d.amount)} ${SYM[d.currency]}`
  for (const d of after.debts) {
    const p = prevDebt.get(d.id)
    if (!p) out.push(`Новий борг. ${debtLine(d)}`)
    else if (p.updatedAt !== d.updatedAt) out.push(`Змінено борг. ${debtLine(d)}`)
  }
  for (const d of before.debts) if (!nextDebt.has(d.id)) out.push(`Видалено борг. ${debtLine(d)}`)
  return out
}

/** True when the change is only an automatic rate refresh: no backup or message for that. */
export function onlyRatesChanged(before: AppData, after: AppData): boolean {
  if (before.transactions !== after.transactions || before.debts !== after.debts || before.categories !== after.categories) return false
  const strip = (s: AppData['settings']) => ({ ...s, rates: null, ratesDate: null, updatedAt: 0 })
  return JSON.stringify(strip(before.settings)) === JSON.stringify(strip(after.settings))
}

// ---------- the automatic queue on this device ----------

type Pending = { clientId: string; notes: string[]; tries: number }
const newId = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`)

/** Sends the current state now. The same clientId is reused on retry, so the server never makes a duplicate copy. */
async function push(data: AppData, p: Pick<Pending, 'notes'> & { clientId?: string; manual?: boolean }) {
  const st = cachedStatus()
  const { file, filename } = buildBackup(data)
  const res = await call<TgStatus & { backedUp: boolean }>('push', {
    clientId: p.clientId ?? newId(),
    summary: buildSummary(data),
    backup: st?.autoBackup || p.manual ? file : null,
    filename,
    manual: !!p.manual,
    notes: p.notes,
    caption: `Створено: ${new Date().toLocaleString('uk-UA')}`,
  })
  remember(res)
  return res
}

export async function backupNow(data: AppData) {
  return push(data, { notes: [], manual: true })
}

let timer: ReturnType<typeof setTimeout> | null = null
let getData: (() => AppData) | null = null

async function flush() {
  timer = null
  const pending = readJson<Pending>(PENDING_KEY)
  if (!pending || !getData || !account() || !cachedStatus()?.linked) return
  try {
    await push(getData(), pending)
    // Changes made while this batch was on its way go out as a new batch.
    const now = readJson<Pending>(PENDING_KEY)
    if (now && now.clientId === pending.clientId && now.notes.length > pending.notes.length) {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ clientId: newId(), notes: now.notes.slice(pending.notes.length), tries: 0 }))
      schedule(8000)
    } else localStorage.removeItem(PENDING_KEY)
  } catch (e) {
    // Offline or Telegram/server busy: try again later, with growing pauses.
    const tries = pending.tries + 1
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...pending, tries }))
    console.warn('[kitty] telegram push failed, will retry', e)
    schedule(Math.min(15 * 60_000, 20_000 * 2 ** Math.min(tries, 6)))
  }
}
function schedule(ms: number) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void flush(), ms)
}

/** Watches the diary: after each saved change, waits for a quiet moment and sends one backup with all the change notes. */
export function startTelegramSync(subscribe: (fn: (after: AppData, before: AppData) => void) => void, current: () => AppData) {
  getData = current
  subscribe((after, before) => {
    if (!account() || !cachedStatus()?.linked) return
    if (after === before || after.settings.demoMode || before.settings.demoMode) return
    if (onlyRatesChanged(before, after)) return
    const prev = readJson<Pending>(PENDING_KEY)
    // A fresh id for each new batch; notes pile up until the batch is sent.
    const pending: Pending = prev ?? { clientId: newId(), notes: [], tries: 0 }
    const lines = describeChanges(before, after)
    // A restore or bulk import would be a wall of text: one line is enough.
    pending.notes = [...pending.notes, ...(lines.length > 8 ? [`Оновлено записів: ${lines.length}`] : lines)].slice(-20)
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending))
    schedule(8000)
  })
  const retry = () => { if (readJson<Pending>(PENDING_KEY)) schedule(1500) }
  window.addEventListener('online', retry)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { retry(); void fetchStatus().catch(() => {}) } })
  retry()
}
