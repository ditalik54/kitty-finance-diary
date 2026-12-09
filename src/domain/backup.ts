import { D } from '../lib/money'
import { isValidISO } from '../lib/dates'
import type { AppData, BackupFile, Category, Debt, PlannedExpense, Settings, Transaction } from './types'
import { CURRENCIES } from './types'
import { defaultSettings } from './defaults'
import { buildHistory } from './history'
import { KIND_LABELS } from './defaults'
import { pnlItems } from './reports'
import { isAvatar } from '../lib/image'

export function makeBackup(data: AppData): BackupFile {
  return { app: 'kitty-finance-diary', version: 1, exportedAt: new Date().toISOString(), data }
}

const isCur = (c: unknown) => typeof c === 'string' && (CURRENCIES as readonly string[]).includes(c)
const isNum = (v: unknown) => typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)
const isStr = (v: unknown) => typeof v === 'string'

function checkSalary(t: Record<string, unknown>): boolean {
  const s = t.salary as Record<string, unknown> | undefined
  if (s === undefined) return true
  if (t.kind !== 'income' || !s || s.source !== 'salary' || !isStr(s.at) || !isStr(s.userId)) return false
  return (s.type === 'bank' && t.currency === 'PLN') || (s.type === 'cash' && t.currency === 'EUR')
}

function checkTx(t: Record<string, unknown>): boolean {
  if (!isStr(t.id) || !isStr(t.date) || !isValidISO(t.date as string) || typeof t.createdAt !== 'number') return false
  switch (t.kind) {
    case 'income':
    case 'expense':
      return isCur(t.currency) && isNum(t.amount) && isNum(t.rateToPln) && isStr(t.categoryId) && checkSalary(t)
    case 'deposit':
    case 'withdrawal':
      return isCur(t.currency) && isNum(t.amount)
    case 'adjustment':
      return isCur(t.currency) && isNum(t.delta)
    case 'exchange':
      return isCur(t.fromCurrency) && isCur(t.toCurrency) && isNum(t.fromAmount) && isNum(t.toAmount) && isNum(t.rate)
    case 'debt_payment':
      return isStr(t.debtId) && isCur(t.walletCurrency) && isNum(t.walletAmount) && isNum(t.debtAmount) && isNum(t.rate)
    default:
      return false
  }
}

function checkDebt(d: Record<string, unknown>): boolean {
  const o = d.origin as Record<string, unknown> | undefined
  const originOk = !!o && (o.type === 'none' || (o.type === 'wallet' && isCur(o.currency) && isNum(o.amount)) || (o.type === 'pnl' && isStr(o.categoryId) && isNum(o.rateToPln)))
  return isStr(d.id) && (d.direction === 'i_owe' || d.direction === 'owed_to_me') && isStr(d.person) && isNum(d.amount) &&
    isCur(d.currency) && isStr(d.createdDate) && isValidISO(d.createdDate as string) && originOk
}

function checkPlanned(p: Record<string, unknown>): boolean {
  return isStr(p.id) && isStr(p.title) && isNum(p.amount) && isCur(p.currency) && isStr(p.categoryId) && (p.repeat === 'monthly' || p.repeat === 'once')
}

/** Parses and validates a backup file. Throws an Error with a readable message. */
export function parseBackup(text: string): AppData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('Цей файл не є коректним JSON.')
  }
  const b = raw as Partial<BackupFile>
  if (!b || b.app !== 'kitty-finance-diary' || !b.data) throw new Error('Це не резервна копія Kitty Finance Diary.')
  const d = b.data as Partial<AppData>
  if (!Array.isArray(d.transactions) || !Array.isArray(d.debts) || !Array.isArray(d.categories)) {
    throw new Error('У резервній копії бракує гаманців, боргів або категорій.')
  }
  const badTx = d.transactions.findIndex((t) => !checkTx(t as unknown as Record<string, unknown>))
  if (badTx >= 0) throw new Error(`Транзакцію №${badTx + 1} у резервній копії пошкоджено.`)
  const badDebt = d.debts.findIndex((x) => !checkDebt(x as unknown as Record<string, unknown>))
  if (badDebt >= 0) throw new Error(`Борг №${badDebt + 1} у резервній копії пошкоджено.`)
  // Planned expenses came later: older backups have none.
  const plannedRaw = Array.isArray(d.planned) ? d.planned : []
  const badPlan = plannedRaw.findIndex((p) => !checkPlanned(p as unknown as Record<string, unknown>))
  if (badPlan >= 0) throw new Error(`Заплановану витрату №${badPlan + 1} у резервній копії пошкоджено.`)
  const cats = d.categories.filter((c): c is Category => !!c && isStr(c.id) && isStr(c.name) && (c.type === 'income' || c.type === 'expense'))
  const settings: Settings = { ...defaultSettings(), ...(d.settings ?? {}), id: 'settings', cloudSync: false }
  if (!isAvatar(settings.avatar)) settings.avatar = ''
  return {
    transactions: d.transactions.map((t) => Object.assign({ note: '', updatedAt: t.createdAt }, t)) as Transaction[],
    debts: d.debts.map((x) => Object.assign({ description: '', dueDate: '', updatedAt: x.createdAt }, x)) as Debt[],
    categories: cats,
    planned: plannedRaw.map((p) => Object.assign({ note: '', dueDate: '', day: 1, method: 'card' }, p)) as PlannedExpense[],
    settings,
  }
}

const csvCell = (v: string) => {
  // Neutralise spreadsheet formulas and quote everything.
  const s = /^[=+\-@\t\r]/.test(v) && !/^-?\d/.test(v) ? `'${v}` : v
  return `"${s.replace(/"/g, '""')}"`
}

export function historyCsv(data: AppData): string {
  const cats = new Map(data.categories.map((c) => [c.id, c.name]))
  const pnl = new Map(pnlItems(data).map((p) => [p.id, p]))
  const header = ['Дата', 'Тип', 'Опис', 'Категорія', 'Валюта', 'Сума', 'Друга валюта', 'Друга сума', 'Курс', 'Сума в PLN (дохід/витрата)', 'Деталі', 'Нотатка']
  const rows = buildHistory(data).map((h) => {
    const [a, b] = h.amounts
    const face = h.faceValue
    let rate = ''
    if (h.ref.type === 'tx') {
      const t = h.ref.tx
      if (t.kind === 'exchange' || t.kind === 'debt_payment') rate = D(t.rate).toString()
      if (t.kind === 'income' || t.kind === 'expense') rate = D(t.rateToPln).toString()
    }
    const p = pnl.get(h.ref.type === 'tx' ? h.ref.tx.id : h.ref.debt.id)
    return [
      h.date,
      KIND_LABELS[h.kind],
      h.title,
      h.categoryId ? cats.get(h.categoryId) ?? '' : '',
      a?.currency ?? face?.currency ?? '',
      a ? a.amount.toFixed(2) : face ? face.amount.toFixed(2) : '',
      b?.currency ?? '',
      b ? b.amount.toFixed(2) : '',
      rate,
      p ? (p.type === 'expense' ? p.pln.negated() : p.pln).toFixed(2) : '',
      h.subtitle,
      h.note,
    ].map(csvCell).join(',')
  })
  return '﻿' + [header.map(csvCell).join(','), ...rows].join('\r\n')
}
