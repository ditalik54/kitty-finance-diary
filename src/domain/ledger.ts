import { D, ZERO, Decimal } from '../lib/money'
import { today } from '../lib/dates'
import type { AppData, Currency, Debt, DebtPaymentTx, ISODate, Transaction } from './types'
import { CURRENCIES } from './types'

/** A single signed change to one wallet. Every balance is the sum of its movements. */
export interface Movement {
  currency: Currency
  amount: Decimal
  date: ISODate
  createdAt: number
  sourceId: string
  source: 'tx' | 'debt'
}

export function txMovements(tx: Transaction, debts: Map<string, Debt>): Omit<Movement, 'date' | 'createdAt' | 'sourceId' | 'source'>[] {
  switch (tx.kind) {
    case 'income':
    case 'deposit':
      return [{ currency: tx.currency, amount: D(tx.amount) }]
    case 'expense':
    case 'withdrawal':
      return [{ currency: tx.currency, amount: D(tx.amount).negated() }]
    case 'adjustment':
      return [{ currency: tx.currency, amount: D(tx.delta) }]
    case 'exchange':
      return [
        { currency: tx.fromCurrency, amount: D(tx.fromAmount).negated() },
        { currency: tx.toCurrency, amount: D(tx.toAmount) },
      ]
    case 'debt_payment': {
      const debt = debts.get(tx.debtId)
      if (!debt) return []
      // I owe: I pay out of my wallet. Owed to me: the money comes into my wallet.
      const amt = D(tx.walletAmount)
      return [{ currency: tx.walletCurrency, amount: debt.direction === 'i_owe' ? amt.negated() : amt }]
    }
  }
}

export function debtOriginMovements(debt: Debt): Omit<Movement, 'date' | 'createdAt' | 'sourceId' | 'source'>[] {
  if (debt.origin.type !== 'wallet') return []
  const amt = D(debt.origin.amount)
  // Borrowed money arrives in my wallet; lent money leaves it.
  return [{ currency: debt.origin.currency, amount: debt.direction === 'i_owe' ? amt : amt.negated() }]
}

export function allMovements(data: Pick<AppData, 'transactions' | 'debts'>): Movement[] {
  const debts = new Map(data.debts.map((d) => [d.id, d]))
  const out: Movement[] = []
  for (const tx of data.transactions) {
    for (const m of txMovements(tx, debts)) out.push({ ...m, date: tx.date, createdAt: tx.createdAt, sourceId: tx.id, source: 'tx' })
  }
  for (const debt of data.debts) {
    for (const m of debtOriginMovements(debt)) out.push({ ...m, date: debt.createdDate, createdAt: debt.createdAt, sourceId: debt.id, source: 'debt' })
  }
  return out
}

export type Balances = Record<Currency, Decimal>

export function computeBalances(data: Pick<AppData, 'transactions' | 'debts'>): Balances {
  const b: Balances = { PLN: ZERO, USD: ZERO, EUR: ZERO }
  for (const m of allMovements(data)) b[m.currency] = b[m.currency].plus(m.amount)
  return b
}

/** Movements for one wallet in chronological order, with the running balance after each one. */
export function walletLedger(data: Pick<AppData, 'transactions' | 'debts'>, currency: Currency) {
  const ms = allMovements(data)
    .filter((m) => m.currency === currency)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
  let run = ZERO
  return ms.map((m) => {
    run = run.plus(m.amount)
    return { ...m, balance: run }
  })
}

export interface DebtState {
  debt: Debt
  payments: DebtPaymentTx[]
  repaid: Decimal
  remaining: Decimal
  progress: number
  status: 'active' | 'overdue' | 'paid'
}

export function debtState(debt: Debt, transactions: Transaction[], onDate: ISODate = today()): DebtState {
  const payments = transactions
    .filter((t): t is DebtPaymentTx => t.kind === 'debt_payment' && t.debtId === debt.id)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
  const repaid = payments.reduce((acc, p) => acc.plus(D(p.debtAmount)), ZERO)
  const total = D(debt.amount)
  const remaining = Decimal.max(total.minus(repaid), ZERO)
  const progress = total.isZero() ? 1 : Math.min(1, repaid.dividedBy(total).toNumber())
  const status: DebtState['status'] = remaining.isZero() ? 'paid' : debt.dueDate && debt.dueDate < onDate ? 'overdue' : 'active'
  return { debt, payments, repaid, remaining, progress, status }
}

/**
 * Checks a proposed new state against the current one.
 * - A wallet may not end up negative because of this change.
 *   (If it was already negative before, the change may not make it worse.)
 * - A debt may never be repaid beyond its total.
 */
export function validateChange(before: AppData, after: AppData): string | null {
  const b0 = computeBalances(before)
  const b1 = computeBalances(after)
  for (const c of CURRENCIES) {
    if (b1[c].isNegative() && b1[c].lessThan(b0[c])) {
      return `Недостатньо коштів у гаманці ${c}. Баланс став би ${b1[c].toFixed(2)} ${c}.`
    }
  }
  for (const debt of after.debts) {
    const s = debtState(debt, after.transactions)
    if (s.repaid.greaterThan(D(debt.amount))) {
      const prev = before.debts.find((d) => d.id === debt.id)
      const prevRepaid = prev ? debtState(prev, before.transactions).repaid : ZERO
      if (!prev || s.repaid.greaterThan(prevRepaid) || D(debt.amount).lessThan(D(prev.amount))) {
        return `Погашення для «${debt.person}» перевищили б суму боргу ${D(debt.amount).toFixed(2)} ${debt.currency}.`
      }
    }
  }
  return null
}
