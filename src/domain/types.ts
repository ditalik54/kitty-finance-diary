/**
 * Core domain model. Money amounts are stored as decimal strings ("1980.00")
 * and are only ever manipulated through Decimal (see lib/money.ts).
 * Wallet balances are never stored: they are derived from the records below.
 */

export const CURRENCIES = ['PLN', 'USD', 'EUR'] as const
export type Currency = (typeof CURRENCIES)[number]

export type ISODate = string // 'YYYY-MM-DD' (local calendar date)

export type CategoryType = 'expense' | 'income'

export interface Category {
  id: string
  name: string
  type: CategoryType
  color: string
  /** Built-in fallback ("Other") which can be renamed but never deleted. */
  isFallback?: boolean
  createdAt: number
}

export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'other'

interface BaseTx {
  id: string
  date: ISODate
  note: string
  createdAt: number
  updatedAt: number
}

/** Income or expense. Amount is in the wallet's currency; rateToPln converts it for reporting. */
export interface IncomeExpenseTx extends BaseTx {
  kind: 'income' | 'expense'
  currency: Currency
  amount: string
  rateToPln: string
  categoryId: string
  method: PaymentMethod
  details: string
  /** Present only on salary records created from the Salary page. */
  salary?: SalaryMeta
}

export type SalaryType = 'bank' | 'cash'
/** Bank salary is always PLN, cash salary is always EUR. */
export const SALARY_CURRENCY: Record<SalaryType, Currency> = { bank: 'PLN', cash: 'EUR' }

export interface SalaryMeta {
  source: 'salary'
  type: SalaryType
  /** Exact local moment of recording, ISO 8601 with the user's UTC offset. */
  at: string
  userId: string
}

/** Moving money into / out of a wallet without it being income or expense. */
export interface WalletMoveTx extends BaseTx {
  kind: 'deposit' | 'withdrawal'
  currency: Currency
  amount: string
}

/** Manual balance correction. delta is signed. */
export interface AdjustmentTx extends BaseTx {
  kind: 'adjustment'
  currency: Currency
  delta: string
}

/** One linked record with two wallet movements: -fromAmount fromCurrency, +toAmount toCurrency. */
export interface ExchangeTx extends BaseTx {
  kind: 'exchange'
  fromCurrency: Currency
  fromAmount: string
  toCurrency: Currency
  toAmount: string
  /** Exact historical rate: toAmount / fromAmount (units of toCurrency per 1 fromCurrency). */
  rate: string
  location: string
}

/** Repayment of a debt. debtAmount is in the debt's currency, walletAmount in the wallet's currency. */
export interface DebtPaymentTx extends BaseTx {
  kind: 'debt_payment'
  debtId: string
  walletCurrency: Currency
  walletAmount: string
  debtAmount: string
  /** walletAmount / debtAmount (wallet currency per 1 debt currency). "1" when currencies match. */
  rate: string
}

export type Transaction = IncomeExpenseTx | WalletMoveTx | AdjustmentTx | ExchangeTx | DebtPaymentTx
export type TxKind = Transaction['kind']

export type DebtDirection = 'i_owe' | 'owed_to_me'

/**
 * How the debt entered the books when it was created:
 * - none:   just a record (e.g. a promise or an unpaid bill), no wallet movement
 * - wallet: money physically moved (I borrowed into a wallet / I lent from a wallet)
 * - pnl:    recognised once as an expense (I owe) or income (owed to me) on creation
 */
export type DebtOrigin =
  | { type: 'none' }
  | { type: 'wallet'; currency: Currency; amount: string }
  | { type: 'pnl'; categoryId: string; rateToPln: string }

export interface Debt {
  id: string
  direction: DebtDirection
  person: string
  amount: string
  currency: Currency
  createdDate: ISODate
  dueDate: ISODate | ''
  description: string
  origin: DebtOrigin
  createdAt: number
  updatedAt: number
}

export type DisplayRateSource = 'manual' | 'average' | 'last'
export type ThemeMode = 'light' | 'dark' | 'system'

export interface Settings {
  id: 'settings'
  /** PLN per 1 unit of currency, set by the user. */
  rates: { USD: string; EUR: string }
  /** Keep rates in sync with the NBP official table automatically. */
  autoRates: boolean
  /** NBP table date of the current rates ('' when typed by hand). */
  ratesDate: string
  displayRateSource: DisplayRateSource
  dashboardCurrency: Currency
  locale: 'uk-UA' | 'pl-PL' | 'en-US' | 'en-GB'
  currencyStyle: 'symbol' | 'code'
  monthlyBudget: string
  theme: ThemeMode
  decorations: boolean
  /** Optional personal picture shown instead of the bow logo (small JPEG data URL). */
  avatar: string
  /** Fixed salary amounts used by the Salary buttons ('' until configured). */
  salaryBank: string
  salaryCash: string
  /** Optional PIN lock against accidental changes ('' hash = off). */
  lock: { salt: string; hash: string }
  /** Ask for confirmation when adding more than this many PLN (equivalent) at once. '' = off. */
  bigAmount: string
  demoMode: boolean
  cloudSync: boolean
  updatedAt: number
}

export interface AppData {
  transactions: Transaction[]
  debts: Debt[]
  categories: Category[]
  settings: Settings
}

export interface BackupFile {
  app: 'kitty-finance-diary'
  version: 1
  exportedAt: string
  data: AppData
}
