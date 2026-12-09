import { toISO } from '../lib/dates'
import type { AppData, Debt, Transaction } from './types'
import { defaultCategories, defaultSettings } from './defaults'

/** Sample data for the clearly labelled demo mode only. Never loaded automatically. */
export function demoData(now = new Date()): AppData {
  const d = (daysAgo: number) => toISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo))
  let t = Date.now() - 1_000_000
  const base = (id: string, date: string, note = '') => ({ id: `demo-${id}`, date, note, createdAt: ++t, updatedAt: t })
  const ie = (id: string, kind: 'income' | 'expense', days: number, amount: string, categoryId: string, note: string, currency: 'PLN' | 'USD' | 'EUR' = 'PLN', rate = '1') =>
    ({ ...base(id, d(days), note), kind, currency, amount, rateToPln: rate, categoryId, method: 'card' as const, details: '' })

  const transactions: Transaction[] = [
    { ...base('dep1', d(40), 'Початковий баланс'), kind: 'deposit', currency: 'PLN', amount: '4200.00' },
    { ...base('dep2', d(40), 'Заощадження на подорож'), kind: 'deposit', currency: 'USD', amount: '1200.00' },
    { ...base('dep3', d(40), 'Готівка з відпустки'), kind: 'deposit', currency: 'EUR', amount: '650.00' },
    ie('inc1', 'income', 35, '6800.00', 'inc-salary', 'Зарплата'),
    ie('inc2', 'income', 5, '6800.00', 'inc-salary', 'Зарплата'),
    ie('exp1', 'expense', 34, '2300.00', 'exp-housing', 'Оренда'),
    ie('exp2', 'expense', 4, '2300.00', 'exp-housing', 'Оренда'),
    ie('exp3', 'expense', 3, '186.40', 'exp-groceries', 'Продукти на тиждень'),
    ie('exp4', 'expense', 2, '64.00', 'exp-restaurants-food', 'Бранч з Олею'),
    ie('exp5', 'expense', 1, '249.99', 'exp-clothing', 'Шовкова блузка'),
    ie('exp6', 'expense', 6, '49.99', 'exp-subscriptions', 'Стрімінг'),
    ie('exp7', 'expense', 30, '320.00', 'exp-fuel', 'Пальне'),
    ie('exp8', 'expense', 8, '38.50', 'exp-health-personal-care', 'Крем для рук', 'EUR', '4.27'),
    { ...base('ex1', d(10), ''), kind: 'exchange', fromCurrency: 'USD', fromAmount: '500.00', toCurrency: 'PLN', toAmount: '1980.00', rate: '3.96', location: 'Kantor, Nowy Świat' },
    { ...base('ex2', d(7), ''), kind: 'exchange', fromCurrency: 'EUR', fromAmount: '200.00', toCurrency: 'PLN', toAmount: '852.00', rate: '4.26', location: '' },
    { ...base('pay1', d(3), 'Перший внесок'), kind: 'debt_payment', debtId: 'demo-debt1', walletCurrency: 'PLN', walletAmount: '400.00', debtAmount: '400.00', rate: '1' },
  ]
  const debts: Debt[] = [
    {
      id: 'demo-debt1', direction: 'i_owe', person: 'Катя', amount: '1200.00', currency: 'PLN', createdDate: d(20), dueDate: d(-25),
      description: 'Позика на заставу за квартиру', origin: { type: 'wallet', currency: 'PLN', amount: '1200.00' }, createdAt: ++t, updatedAt: t,
    },
    {
      id: 'demo-debt2', direction: 'owed_to_me', person: 'Марко', amount: '150.00', currency: 'EUR', createdDate: d(12), dueDate: '',
      description: 'Квитки на концерт', origin: { type: 'wallet', currency: 'EUR', amount: '150.00' }, createdAt: ++t, updatedAt: t,
    },
  ]
  return {
    transactions,
    debts,
    planned: [],
    categories: defaultCategories(),
    settings: { ...defaultSettings(), demoMode: true, monthlyBudget: '4500.00', rates: { USD: '3.98', EUR: '4.27' } },
  }
}
