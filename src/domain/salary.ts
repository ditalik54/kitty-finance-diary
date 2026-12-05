import { CATEGORY_SALARY_ID } from './defaults'
import { SALARY_CURRENCY, type AppData, type Category, type IncomeExpenseTx, type SalaryType, type Transaction } from './types'
import { localStamp } from '../lib/dates'
import { toMoney, toRate, D } from '../lib/money'

export const SALARY_LABELS: Record<SalaryType, string> = { bank: 'Зарплата на карту', cash: 'Зарплата готівкою' }

export const isSalary = (t: Transaction): t is IncomeExpenseTx & { salary: NonNullable<IncomeExpenseTx['salary']> } =>
  t.kind === 'income' && !!t.salary && t.salary.source === 'salary'

export const salaryAmountOf = (data: Pick<AppData, 'settings'>, type: SalaryType) =>
  type === 'bank' ? data.settings.salaryBank : data.settings.salaryCash

/** Income category for salary: the built-in "Зарплата" if it still exists, else the income fallback. */
export function salaryCategoryId(categories: Category[]): string {
  return (
    categories.find((c) => c.id === CATEGORY_SALARY_ID)?.id ??
    categories.find((c) => c.type === 'income' && /зарплат|salary/i.test(c.name))?.id ??
    categories.find((c) => c.type === 'income' && c.isFallback)?.id ??
    categories.find((c) => c.type === 'income')?.id ??
    ''
  )
}

/** One salary income record stamped with the exact local moment of the click. */
export function buildSalaryTx(data: AppData, type: SalaryType, userId: string, id: string, now: Date = new Date()): IncomeExpenseTx {
  const amount = salaryAmountOf(data, type)
  if (!amount || !D(amount).isPositive()) throw new Error('Спочатку вкажіть суму зарплати.')
  const currency = SALARY_CURRENCY[type]
  const at = localStamp(now)
  const ts = now.getTime()
  return {
    id,
    kind: 'income',
    currency,
    amount: toMoney(amount),
    rateToPln: currency === 'PLN' ? '1' : toRate(data.settings.rates.EUR),
    categoryId: salaryCategoryId(data.categories),
    method: type === 'bank' ? 'transfer' : 'cash',
    note: SALARY_LABELS[type],
    details: '',
    date: at.slice(0, 10),
    createdAt: ts,
    updatedAt: ts,
    salary: { source: 'salary', type, at, userId },
  }
}
