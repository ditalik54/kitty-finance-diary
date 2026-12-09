/* Telegram for Kitty, without a server.
   Each person creates their own bot in @BotFather and pastes its token in Settings. The token stays on
   this device only (never in backups, never sent anywhere except api.telegram.org). The app talks to the
   Telegram Bot API directly: it links the chat with a one-time code, sends a JSON backup file and short
   plain-text notes after each change, and the daily report. Work waits in a small queue on the device,
   so a Telegram outage never blocks saving and nothing is lost: it is retried later. */

import type { AppData, Transaction } from '../domain/types'
import { makeBackup, parseBackup } from '../domain/backup'
import { computeBalances } from '../domain/ledger'
import { debtOverview, settingsPlnRates } from '../domain/reports'
import { KIND_LABELS } from '../domain/defaults'
import { SALARY_LABELS } from '../domain/salary'
import { buildStatsText, type Summary } from './tgStats'

const CONF_KEY = 'kitty-tg'
const QUEUE_KEY = 'kitty-tg-queue'
const LINK_TTL_MS = 15 * 60_000
const MAX_TRIES = 8

export interface TgConf {
  token: string
  botUsername: string
  chatId: number | null
  name: string
  linkedAt: string | null
  autoBackup: boolean
  autoMessages: boolean
  dailyStats: boolean
  dailyTime: string
  statsOnChange: boolean
  lastBackupAt: string | null
  lastBackupHash: string
  lastBackupFileId: string
  lastDaily: string
  lastSyncAt: string | null
  lastError: string | null
  offset: number
  link: { code: string; until: number } | null
}

const DEFAULT: TgConf = {
  token: '', botUsername: '', chatId: null, name: '', linkedAt: null,
  autoBackup: true, autoMessages: true, dailyStats: false, dailyTime: '21:00', statsOnChange: true,
  lastBackupAt: null, lastBackupHash: '', lastBackupFileId: '', lastDaily: '', lastSyncAt: null, lastError: null, offset: 0, link: null,
}

type Listener = (c: TgConf) => void
const listeners = new Set<Listener>()
export const onConfChange = (fn: Listener) => { listeners.add(fn); return () => { listeners.delete(fn) } }

export function conf(): TgConf {
  try { return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(CONF_KEY) ?? '{}') as Partial<TgConf>) } } catch { return { ...DEFAULT } }
}
function saveConf(patch: Partial<TgConf>): TgConf {
  const next = { ...conf(), ...patch }
  localStorage.setItem(CONF_KEY, JSON.stringify(next))
  listeners.forEach((l) => l(next))
  return next
}
export const isLinked = () => { const c = conf(); return !!c.token && c.chatId !== null }

// ---------- Telegram Bot API ----------

class TgError extends Error {
  status: number
  retryAfter?: number
  constructor(message: string, status: number, retryAfter?: number) { super(message); this.status = status; this.retryAfter = retryAfter }
}

async function tg<T = unknown>(method: string, body?: Record<string, unknown> | FormData, token = conf().token): Promise<T> {
  if (!token) throw new TgError('Спершу вставте токен бота.', 0)
  let res: Response
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, body instanceof FormData
      ? { method: 'POST', body }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  } catch {
    throw new TgError('Немає зв’язку з Telegram.', 0)
  }
  const j = await res.json().catch(() => ({})) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } }
  if (!j.ok) {
    const msg = res.status === 401 || res.status === 404 ? 'Telegram не прийняв токен. Перевірте його в @BotFather.'
      : res.status === 403 ? 'Бот заблоковано в Telegram. Розблокуйте його й підключіть знову.'
      : `Telegram: ${j.description ?? res.status}`
    throw new TgError(msg, res.status, j.parameters?.retry_after)
  }
  return j.result as T
}
const sendText = (text: string) => tg('sendMessage', { chat_id: conf().chatId, text, disable_web_page_preview: true })

// ---------- setup and linking ----------

const TOKEN_RE = /^\d{5,15}:[\w-]{30,60}$/

/** Checks the token with Telegram and remembers it on this device. */
export async function setToken(raw: string): Promise<TgConf> {
  const token = raw.trim()
  if (!TOKEN_RE.test(token)) throw new Error('Це не схоже на токен бота. Він має вигляд 123456789:AAE…')
  const me = await tg<{ username: string }>('getMe', {}, token)
  // A bot set up with a webhook elsewhere cannot be read here; switch it to plain updates.
  await tg('deleteWebhook', { drop_pending_updates: false }, token).catch(() => {})
  return saveConf({ ...DEFAULT, token, botUsername: me.username })
}

const randomCode = () => {
  const a = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** A one-time link with a fresh code, valid for 15 minutes. */
export function startLink(): string {
  const c = conf()
  const code = randomCode()
  saveConf({ link: { code, until: Date.now() + LINK_TTL_MS } })
  return `https://t.me/${c.botUsername}?start=${code}`
}

type Update = { update_id: number; message?: { chat: { id: number; type: string }; from?: { first_name?: string; last_name?: string }; text?: string } }

/** Reads new messages to the bot: the /start code that links the chat, and the /stats and /backup commands. */
export async function pollUpdates(): Promise<TgConf> {
  const c = conf()
  if (!c.token) return c
  const updates = await tg<Update[]>('getUpdates', { offset: c.offset, timeout: 0, allowed_updates: ['message'] })
  for (const u of updates) {
    // Save the offset first: each message is handled once, even if this run stops halfway.
    saveConf({ offset: Math.max(conf().offset, u.update_id + 1) })
    const m = u.message
    if (!m?.text || m.chat.type !== 'private') continue
    const text = m.text.trim()
    const cur = conf()
    if (text.startsWith('/start')) {
      const code = text.split(/\s+/)[1] ?? ''
      const ok = !!cur.link && code === cur.link.code && Date.now() < cur.link.until
      if (!ok) {
        if (cur.chatId !== m.chat.id) await tg('sendMessage', { chat_id: m.chat.id, text: 'Щоб підключити Telegram, відкрийте Kitty → Налаштування → Telegram і натисніть «Підключити Telegram».' }).catch(() => {})
        continue
      }
      const name = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || 'Telegram'
      saveConf({ chatId: m.chat.id, name, linkedAt: new Date().toISOString(), link: null, lastError: null })
      await sendText('Telegram підключено до Kitty.\nСюди надходитимуть резервні копії файлом JSON і повідомлення про зміни.\nКоманди: /stats, /backup.').catch(() => {})
      // The first backup goes out at once.
      enqueue({ kind: 'backup', id: `link-${Date.now()}`, force: true })
      continue
    }
    // Only the linked chat gets financial data.
    if (m.chat.id !== cur.chatId) continue
    if (text === '/stats') enqueue({ kind: 'stats', id: `cmd-${u.update_id}` })
    else if (text === '/backup') enqueue({ kind: 'backup', id: `cmd-${u.update_id}`, force: true })
    else await sendText('Команди: /stats — статистика, /backup — резервна копія.').catch(() => {})
  }
  return conf()
}

export async function unlink(): Promise<TgConf> {
  if (isLinked()) await sendText('Telegram від’єднано в застосунку Kitty.').catch(() => {})
  localStorage.removeItem(QUEUE_KEY)
  return saveConf({ chatId: null, name: '', linkedAt: null, link: null, lastError: null })
}
/** Forgets the bot on this device. */
export function forgetBot(): TgConf {
  localStorage.removeItem(QUEUE_KEY)
  localStorage.removeItem(CONF_KEY)
  const c = conf()
  listeners.forEach((l) => l(c))
  return c
}

export const saveTgSettings = (patch: Partial<Pick<TgConf, 'autoBackup' | 'autoMessages' | 'dailyStats' | 'dailyTime' | 'statsOnChange'>>) => saveConf(patch)

export async function sendTest() {
  if (!isLinked()) throw new Error('Telegram ще не підключено.')
  await sendText('Тестове повідомлення від Kitty. Усе працює.')
}

// ---------- what gets sent ----------

const p2 = (n: number) => String(n).padStart(2, '0')
const fileStamp = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`
export const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Warsaw'

/** Balances and open debts, per person and currency. */
export function buildSummary(data: AppData): Summary {
  const b = computeBalances(data)
  const ov = debtOverview(data, settingsPlnRates(data.settings))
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

/** The statistics message, from the diary as it is right now. TOTAL uses the app's NBP rates and their date. */
export function statsText(data: AppData, now = new Date()): string {
  const s = buildSummary(data)
  return buildStatsText(s, { ...s.rates, fromApp: !data.settings.ratesDate }, now, now, tz())
}

/** The JSON backup: the app's normal backup format (restorable in Settings), plus its creation time. The PIN hash is left out. */
export function buildBackup(data: AppData, now = new Date()) {
  const { lock: _lock, ...settings } = data.settings
  void _lock
  return {
    file: { ...makeBackup({ ...data, settings: settings as AppData['settings'] }), createdAt: now.toISOString(), createdAtLocal: now.toString(), timeZone: tz() },
    filename: `kitty-backup-${fileStamp(now)}.json`,
  }
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const amt = (v: string) => Number(v).toFixed(2)
const SYM = { PLN: 'zł', EUR: '€', USD: '$' } as const

function describeTx(t: Transaction, data: AppData): string {
  const cat = (id: string) => data.categories.find((c) => c.id === id)?.name ?? ''
  switch (t.kind) {
    case 'income':
    case 'expense':
      if (t.salary) return `${SALARY_LABELS[t.salary.type]}: ${amt(t.amount)} ${SYM[t.currency]}`
      if (t.planned) return `Сплачено заплановану витрату: ${t.note} — ${amt(t.amount)} ${SYM[t.currency]}`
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
  const prevPlan = new Map((before.planned ?? []).map((p) => [p.id, p]))
  const nextPlan = new Map((after.planned ?? []).map((p) => [p.id, p]))
  const planLine = (p: AppData['planned'][number]) => `${p.title} — ${amt(p.amount)} ${SYM[p.currency]} (${p.repeat === 'monthly' ? 'щомісяця' : 'одноразово'})`
  for (const p of after.planned ?? []) {
    const o = prevPlan.get(p.id)
    if (!o) out.push(`Нова запланована витрата. ${planLine(p)}`)
    else if (o.updatedAt !== p.updatedAt) out.push(`Змінено заплановану витрату. ${planLine(p)}`)
  }
  for (const p of before.planned ?? []) if (!nextPlan.has(p.id)) out.push(`Видалено заплановану витрату. ${planLine(p)}`)
  return out
}

/** True when the change is only an automatic rate refresh: no backup or message for that. */
export function onlyRatesChanged(before: AppData, after: AppData): boolean {
  if (before.transactions !== after.transactions || before.debts !== after.debts || before.categories !== after.categories || before.planned !== after.planned) return false
  const strip = (s: AppData['settings']) => ({ ...s, rates: null, ratesDate: null, updatedAt: 0 })
  return JSON.stringify(strip(before.settings)) === JSON.stringify(strip(after.settings))
}

// ---------- the queue on this device ----------

export type Job =
  | { kind: 'backup'; id: string; force?: boolean; caption?: string }
  | { kind: 'notes'; id: string; lines: string[] }
  | { kind: 'stats'; id: string }
type Queued = Job & { tries: number; next: number }

const readQueue = (): Queued[] => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as Queued[] } catch { return [] } }
const writeQueue = (q: Queued[]) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q))
export const queueSize = () => readQueue().length

/** Adds a job once: a job with the same id (the same operation) is never queued twice. */
export function enqueue(job: Job, delay = job.kind === 'stats' ? 200 : 6000) {
  const q = readQueue()
  if (q.some((j) => j.id === job.id)) return
  // One backup (and one change report) in the queue is enough: they always send the newest data.
  if (job.kind === 'backup' && !job.force && q.some((j) => j.kind === 'backup')) return
  if (job.kind === 'stats' && job.id.startsWith('change-') && q.some((j) => j.id.startsWith('change-'))) return
  q.push({ ...job, tries: 0, next: 0 })
  writeQueue(q)
  schedule(delay)
}

let getData: (() => AppData) | null = null
let freshRates: () => Promise<unknown> = async () => {}
let timer: ReturnType<typeof setTimeout> | null = null
let running = false

function schedule(ms: number) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => void runQueue(), ms)
}

async function sendBackup(data: AppData, job: { force?: boolean; caption?: string }) {
  const now = new Date()
  const { file, filename } = buildBackup(data, now)
  const hash = await sha256(JSON.stringify(file.data))
  if (!job.force && hash === conf().lastBackupHash) return // nothing new since the last copy
  const fd = new FormData()
  fd.append('chat_id', String(conf().chatId))
  fd.append('caption', [job.caption ?? 'Резервна копія Kitty', `Створено: ${now.toLocaleString('uk-UA')}`].join('\n'))
  fd.append('document', new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }), filename)
  const msg = await tg<{ document?: { file_id: string } }>('sendDocument', fd)
  saveConf({ lastBackupAt: now.toISOString(), lastBackupHash: hash, lastBackupFileId: msg.document?.file_id ?? conf().lastBackupFileId })
}

/** Sends what is due. Never throws; failures wait and are retried with growing pauses. */
export async function runQueue() {
  if (running || !getData || !isLinked()) return
  running = true
  try {
    for (const job of readQueue().filter((j) => j.next <= Date.now())) {
      try {
        const data = getData()
        if (job.kind === 'backup') await sendBackup(data, job)
        else if (job.kind === 'notes') await sendText(job.lines.join('\n').slice(0, 3500))
        else { await freshRates().catch(() => {}); await sendText(statsText(getData())) }
        writeQueue(readQueue().filter((j) => j.id !== job.id))
        saveConf({ lastSyncAt: new Date().toISOString(), lastError: null })
      } catch (e) {
        const err = e instanceof TgError ? e : new TgError(e instanceof Error ? e.message : String(e), 0)
        const tries = job.tries + 1
        const permanent = err.status === 401 || err.status === 403 || err.status === 400 || tries >= MAX_TRIES
        const wait = err.retryAfter ? err.retryAfter * 1000 : Math.min(30 * 60_000, 20_000 * 2 ** (tries - 1))
        writeQueue(readQueue().map((j) => (j.id === job.id ? { ...j, tries, next: Date.now() + wait } : j)).filter((j) => !(permanent && j.id === job.id)))
        saveConf({ lastError: err.message })
        console.warn('[kitty] telegram', job.kind, err.status, err.message)
        if (err.status === 429 || err.status === 0) break // Telegram busy or offline: stop this round
      }
    }
    const due = readQueue()
    if (due.length) schedule(Math.max(1000, Math.min(...due.map((j) => j.next)) - Date.now()))
  } finally {
    running = false
  }
}

export async function backupNow(data: AppData) {
  if (!isLinked()) throw new Error('Telegram ще не підключено.')
  await sendBackup(data, { force: true, caption: 'Резервна копія Kitty (вручну)' })
  saveConf({ lastSyncAt: new Date().toISOString(), lastError: null })
}
export async function sendStatsNow(data: AppData) {
  if (!isLinked()) throw new Error('Telegram ще не підключено.')
  // Fresh NBP rates first, so TOTAL is converted at today's rates.
  await freshRates().catch(() => {})
  await sendText(statsText(getData ? getData() : data))
}

/** Downloads the last backup this device sent to Telegram and checks it. */
export async function latestBackupFromTelegram(): Promise<{ data: AppData; createdAt: string }> {
  const c = conf()
  if (!c.lastBackupFileId) throw new Error('Цей пристрій ще не надсилав резервних копій у Telegram.')
  const f = await tg<{ file_path: string }>('getFile', { file_id: c.lastBackupFileId })
  let text: string
  try {
    const res = await fetch(`https://api.telegram.org/file/bot${c.token}/${f.file_path}`)
    if (!res.ok) throw new Error(String(res.status))
    text = await res.text()
  } catch {
    throw new Error('Не вдалося завантажити файл із Telegram. Збережіть його з чату в «Файли» і відновіть кнопкою «Відновити з резервної копії».')
  }
  const raw = JSON.parse(text) as { createdAt?: string; exportedAt?: string }
  return { data: parseBackup(text), createdAt: raw.createdAt ?? raw.exportedAt ?? '' }
}

/** Queues today's report once, at the first chance after the chosen time. */
export function dailyDue(now = new Date()) {
  const c = conf()
  if (!c.dailyStats || !isLinked()) return
  const today = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`
  const time = `${p2(now.getHours())}:${p2(now.getMinutes())}`
  if (time < c.dailyTime || c.lastDaily === today) return
  saveConf({ lastDaily: today })
  enqueue({ kind: 'stats', id: `daily-${today}` })
}

/** Watches the diary: after each saved change, one note and one backup go out at a quiet moment. */
export function startTelegramSync(subscribe: (fn: (after: AppData, before: AppData) => void) => void, current: () => AppData, refreshRates?: () => Promise<unknown>) {
  getData = current
  if (refreshRates) freshRates = refreshRates
  subscribe((after, before) => {
    if (!isLinked()) return
    if (after === before || after.settings.demoMode || before.settings.demoMode) return
    if (onlyRatesChanged(before, after)) return
    const c = conf()
    if (c.autoMessages) {
      const lines = describeChanges(before, after)
      // A restore or bulk import would be a wall of text: one line is enough.
      if (lines.length) enqueue({ kind: 'notes', id: `notes-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, lines: lines.length > 8 ? [`Оновлено записів: ${lines.length}`] : lines })
    }
    if (c.autoBackup) enqueue({ kind: 'backup', id: `auto-${Date.now()}` })
    // The fresh statistics follow the backup, as a plain-text message.
    if (c.statsOnChange) enqueue({ kind: 'stats', id: `change-${Date.now()}` }, 6000)
  })
  const tick = () => {
    if (document.visibilityState !== 'visible' || !conf().token) return
    dailyDue()
    void pollUpdates().catch(() => {}).finally(() => void runQueue())
  }
  window.addEventListener('online', tick)
  document.addEventListener('visibilitychange', tick)
  setInterval(tick, 30_000)
  tick()
}
