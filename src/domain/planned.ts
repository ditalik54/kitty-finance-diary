import Decimal from 'decimal.js'
import { D, convert, toRate } from '../lib/money'
import { today } from '../lib/dates'
import type { AppData, IncomeExpenseTx, ISODate, PlannedExpense } from './types'
import type { PlnRates } from './reports'

const ZERO = new Decimal(0)
const p2 = (n: number) => String(n).padStart(2, '0')

/** 'YYYY-MM' of a date. */
export const monthOf = (d: ISODate) => d.slice(0, 7)

/** The period a payment belongs to: the month for monthly expenses, 'once' for one-off ones. */
export const periodFor = (p: PlannedExpense, onDate: ISODate = today()) => (p.repeat === 'monthly' ? monthOf(onDate) : 'once')

/** This month's due date of a monthly expense (a short month uses its last day). */
export function dueDateIn(p: PlannedExpense, month: string): ISODate | '' {
  if (p.repeat === 'once') return p.dueDate
  const [y, m] = month.split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return `${y}-${p2(m)}-${p2(Math.min(Math.max(1, p.day || 1), last))}`
}

export interface PlannedState {
  plan: PlannedExpense
  period: string
  due: ISODate | ''
  paid: IncomeExpenseTx | null
  overdue: boolean
}

export function plannedState(p: PlannedExpense, transactions: AppData['transactions'], onDate: ISODate = today()): PlannedState {
  const period = periodFor(p, onDate)
  const paid = (transactions.find((t) => t.kind === 'expense' && t.planned?.id === p.id && t.planned.period === period) as IncomeExpenseTx | undefined) ?? null
  const due = dueDateIn(p, monthOf(onDate))
  return { plan: p, period, due, paid, overdue: !paid && !!due && due < onDate }
}

/** Unpaid planned expenses (this month's monthly ones and the open one-off ones), as a PLN total and per currency. */
export function plannedOverview(data: Pick<AppData, 'planned' | 'transactions'>, rates: PlnRates, onDate: ISODate = today()) {
  const states = (data.planned ?? []).map((p) => plannedState(p, data.transactions, onDate))
  const unpaid = states.filter((s) => !s.paid)
  const unpaidPln = unpaid.reduce((a, s) => a.plus(convert(D(s.plan.amount), s.plan.currency, 'PLN', rates)), ZERO)
  return { states, unpaid, unpaidPln }
}

/** The expense that pays a planned expense now. */
export function buildPlannedPayment(data: Pick<AppData, 'settings'>, p: PlannedExpense, id: string, now = new Date()): IncomeExpenseTx {
  const rateToPln = p.currency === 'PLN' ? '1' : toRate(data.settings.rates[p.currency])
  const date = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`
  return {
    id,
    kind: 'expense',
    date,
    note: p.title,
    details: p.note,
    currency: p.currency,
    amount: p.amount,
    rateToPln,
    categoryId: p.categoryId,
    method: p.method,
    planned: { id: p.id, period: periodFor(p, date) },
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
  }
}
