import type { Category, Settings } from './types'

export const CATEGORY_COLORS = [
  '#d8738f', '#e9a7b8', '#b5838d', '#c99a6b', '#8fa98a', '#7d9bb8', '#a68cc4',
  '#e3b5a4', '#9c6b7e', '#6fa3a0', '#d6a2c4', '#b8a07a', '#a3a3b8', '#c4687a',
]

/** [English name kept only to build stable ids, Ukrainian display name] */
const EXPENSE: [string, string][] = [
  ['Housing', 'Житло'], ['Groceries', 'Продукти'], ['Restaurants & Food', 'Ресторани та їжа'], ['Transportation', 'Транспорт'],
  ['Fuel', 'Пальне'], ['Car Maintenance', 'Обслуговування авто'], ['Shopping', 'Покупки'], ['Clothing', 'Одяг'],
  ['Entertainment', 'Розваги'], ['Health & Personal Care', "Здоров'я та догляд"], ['Subscriptions', 'Підписки'], ['Gifts', 'Подарунки'],
  ['Bills', 'Рахунки'], ['Travel', 'Подорожі'], ['Other', 'Інше'],
]
const INCOME: [string, string][] = [
  ['Salary', 'Зарплата'], ['Freelance', 'Фриланс'], ['Gifts received', 'Отримані подарунки'], ['Refunds', 'Повернення коштів'], ['Other income', 'Інші доходи'],
]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

/** Renames built-in categories saved with their old English names. */
export const LEGACY_CATEGORY_NAMES: Record<string, string> = Object.fromEntries(
  [...EXPENSE.map(([en, uk]) => [`exp-${slug(en)}|${en}`, uk]), ...INCOME.map(([en, uk]) => [`inc-${slug(en)}|${en}`, uk])],
)

export function defaultCategories(now = Date.now()): Category[] {
  return [
    ...EXPENSE.map(([en, name], i) => ({
      id: `exp-${slug(en)}`,
      name,
      type: 'expense' as const,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
      isFallback: en === 'Other' || undefined,
      createdAt: now + i,
    })),
    ...INCOME.map(([en, name], i) => ({
      id: `inc-${slug(en)}`,
      name,
      type: 'income' as const,
      color: CATEGORY_COLORS[(i * 3 + 1) % CATEGORY_COLORS.length],
      isFallback: en === 'Other income' || undefined,
      createdAt: now + 100 + i,
    })),
  ]
}

export function defaultSettings(): Settings {
  return {
    id: 'settings',
    rates: { USD: '4.00', EUR: '4.25' },
    autoRates: true,
    ratesDate: '',
    displayRateSource: 'manual',
    dashboardCurrency: 'PLN',
    locale: 'uk-UA',
    currencyStyle: 'symbol',
    monthlyBudget: '',
    theme: 'light',
    decorations: true,
    avatar: '',
    salaryBank: '',
    salaryCash: '',
    lock: { salt: '', hash: '' },
    bigAmount: '10000',
    demoMode: false,
    cloudSync: false,
    updatedAt: 0,
  }
}

export const METHOD_LABELS = { cash: 'Готівка', card: 'Картка', transfer: 'Банківський переказ', other: 'Інше' } as const

export const KIND_LABELS = {
  income: 'Дохід',
  expense: 'Витрата',
  deposit: 'Поповнення гаманця',
  withdrawal: 'Зняття з гаманця',
  adjustment: 'Коригування балансу',
  exchange: 'Обмін валют',
  debt_payment: 'Погашення боргу',
  debt_created: 'Створення боргу',
} as const

export type HistoryKind = keyof typeof KIND_LABELS

export const CATEGORY_SALARY_ID = 'inc-salary'

/** Categories added after the first release; existing diaries get them once. */
export const ADDED_CATEGORY_IDS = ['exp-bills', 'exp-travel']
