import { D, ZERO, Decimal, convert } from '../lib/money'
import { inRange, monthKey, type DateRange } from '../lib/dates'
import type { AppData, Category, CategoryType, Currency, DisplayRateSource, ExchangeTx, ISODate, Settings, Transaction } from './types'
import { debtState, type Balances, type DebtState } from './ledger'

/* ---------- Exchange journal analytics ---------- */

const byDateDesc = (a: { date: ISODate; createdAt: number }, b: { date: ISODate; createdAt: number }) =>
  a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1

export const exchanges = (txs: Transaction[]) => txs.filter((t): t is ExchangeTx => t.kind === 'exchange').sort(byDateDesc)

export interface AverageRates {
  /** Average PLN paid per 1 unit when buying the currency with PLN. */
  buy: Decimal | null
  boughtUnits: Decimal
  /** Average PLN received per 1 unit when selling the currency for PLN. */
  sell: Decimal | null
  soldUnits: Decimal
  /** Most recent PLN-per-unit rate seen in either direction. */
  last: Decimal | null
  lastDate: ISODate | null
}

/** Weighted average rates per foreign currency (PLN per unit), from the exact stored amounts. */
export function exchangeAverages(txs: Transaction[]): Record<'USD' | 'EUR', AverageRates> {
  const list = exchanges(txs)
  const res = {} as Record<'USD' | 'EUR', AverageRates>
  for (const cur of ['USD', 'EUR'] as const) {
    let plnPaid = ZERO, bought = ZERO, plnGot = ZERO, sold = ZERO
    let last: Decimal | null = null
    let lastDate: ISODate | null = null
    for (const e of list) {
      if (e.fromCurrency === 'PLN' && e.toCurrency === cur) {
        plnPaid = plnPaid.plus(D(e.fromAmount)); bought = bought.plus(D(e.toAmount))
        if (!last) { last = D(e.fromAmount).dividedBy(D(e.toAmount)); lastDate = e.date }
      } else if (e.fromCurrency === cur && e.toCurrency === 'PLN') {
        plnGot = plnGot.plus(D(e.toAmount)); sold = sold.plus(D(e.fromAmount))
        if (!last) { last = D(e.toAmount).dividedBy(D(e.fromAmount)); lastDate = e.date }
      }
    }
    res[cur] = {
      buy: bought.isZero() ? null : plnPaid.dividedBy(bought),
      boughtUnits: bought,
      sell: sold.isZero() ? null : plnGot.dividedBy(sold),
      soldUnits: sold,
      last,
      lastDate,
    }
  }
  return res
}

/** Average USD received per 1 EUR across EUR→USD and USD→EUR exchanges. */
export function crossAverage(txs: Transaction[]): Decimal | null {
  let usd = ZERO, eur = ZERO
  for (const e of exchanges(txs)) {
    if (e.fromCurrency === 'EUR' && e.toCurrency === 'USD') { eur = eur.plus(D(e.fromAmount)); usd = usd.plus(D(e.toAmount)) }
    if (e.fromCurrency === 'USD' && e.toCurrency === 'EUR') { usd = usd.plus(D(e.fromAmount)); eur = eur.plus(D(e.toAmount)) }
  }
  return eur.isZero() ? null : usd.dividedBy(eur)
}

export type PlnRates = Record<Currency, Decimal>

/** Rates used to show the total balance, per the user's chosen source (falls back to manual rates). */
export function displayRates(data: Pick<AppData, 'transactions' | 'settings'>, source: DisplayRateSource = data.settings.displayRateSource) {
  const manual: PlnRates = { PLN: D(1), USD: D(data.settings.rates.USD), EUR: D(data.settings.rates.EUR) }
  if (source === 'manual') return { rates: manual, fallback: [] as Currency[] }
  const avg = exchangeAverages(data.transactions)
  const rates: PlnRates = { ...manual }
  const fallback: Currency[] = []
  for (const c of ['USD', 'EUR'] as const) {
    const r = source === 'average' ? avg[c].buy ?? avg[c].sell : avg[c].last
    if (r) rates[c] = r
    else fallback.push(c)
  }
  return { rates, fallback }
}

export function totalIn(balances: Balances, rates: PlnRates, target: Currency): Decimal {
  return (['PLN', 'USD', 'EUR'] as Currency[]).reduce((acc, c) => acc.plus(convert(balances[c], c, target, rates)), ZERO)
}

/* ---------- Income & expense reporting (PLN is the accounting currency) ---------- */

export interface PnlItem {
  id: string
  date: ISODate
  type: CategoryType
  categoryId: string
  pln: Decimal
  currency: Currency
  amount: Decimal
  source: 'tx' | 'debt'
}

export function pnlItems(data: Pick<AppData, 'transactions' | 'debts'>): PnlItem[] {
  const out: PnlItem[] = []
  for (const t of data.transactions) {
    if (t.kind === 'income' || t.kind === 'expense') {
      out.push({
        id: t.id, date: t.date, type: t.kind, categoryId: t.categoryId, currency: t.currency,
        amount: D(t.amount), pln: D(t.amount).times(D(t.rateToPln)).toDecimalPlaces(2), source: 'tx',
      })
    }
  }
  // A debt recognised as expense/income on creation counts once, here. Repayments never count again.
  for (const d of data.debts) {
    if (d.origin.type === 'pnl') {
      out.push({
        id: d.id, date: d.createdDate, type: d.direction === 'i_owe' ? 'expense' : 'income', categoryId: d.origin.categoryId,
        currency: d.currency, amount: D(d.amount), pln: D(d.amount).times(D(d.origin.rateToPln)).toDecimalPlaces(2), source: 'debt',
      })
    }
  }
  return out
}

export interface CategorySlice { category: Category | undefined; categoryId: string; total: Decimal; share: number }

export function periodSummary(items: PnlItem[], range: DateRange, categories: Category[]) {
  const inP = items.filter((i) => inRange(i.date, range))
  const income = inP.filter((i) => i.type === 'income').reduce((a, i) => a.plus(i.pln), ZERO)
  const expense = inP.filter((i) => i.type === 'expense').reduce((a, i) => a.plus(i.pln), ZERO)
  const map = new Map<string, Decimal>()
  for (const i of inP) if (i.type === 'expense') map.set(i.categoryId, (map.get(i.categoryId) ?? ZERO).plus(i.pln))
  const cats = new Map(categories.map((c) => [c.id, c]))
  const byCategory: CategorySlice[] = [...map.entries()]
    .map(([categoryId, total]) => ({
      categoryId, category: cats.get(categoryId), total,
      share: expense.isZero() ? 0 : total.dividedBy(expense).toNumber(),
    }))
    .sort((a, b) => b.total.comparedTo(a.total))
  return { income, expense, net: income.minus(expense), byCategory, count: inP.length }
}

export function monthlySeries(items: PnlItem[], months: string[]) {
  return months.map((m) => {
    const inM = items.filter((i) => monthKey(i.date) === m)
    return {
      month: m,
      income: inM.filter((i) => i.type === 'income').reduce((a, i) => a.plus(i.pln), ZERO),
      expense: inM.filter((i) => i.type === 'expense').reduce((a, i) => a.plus(i.pln), ZERO),
    }
  })
}

/* ---------- Debts ---------- */

export function debtOverview(data: Pick<AppData, 'debts' | 'transactions'>, rates: PlnRates) {
  const states = data.debts.map((d) => debtState(d, data.transactions))
  const open = states.filter((s) => s.status !== 'paid')
  const sumPln = (list: DebtState[]) => list.reduce((a, s) => a.plus(convert(s.remaining, s.debt.currency, 'PLN', rates)), ZERO)
  const iOwe = open.filter((s) => s.debt.direction === 'i_owe')
  const owedToMe = open.filter((s) => s.debt.direction === 'owed_to_me')
  // Remaining balance per person, per currency (never mixing currencies).
  const people = new Map<string, { person: string; iOwe: Partial<Record<Currency, Decimal>>; owedToMe: Partial<Record<Currency, Decimal>> }>()
  for (const s of open) {
    const key = s.debt.person.trim().toLowerCase()
    const p = people.get(key) ?? { person: s.debt.person.trim(), iOwe: {}, owedToMe: {} }
    const bucket = s.debt.direction === 'i_owe' ? p.iOwe : p.owedToMe
    bucket[s.debt.currency] = (bucket[s.debt.currency] ?? ZERO).plus(s.remaining)
    people.set(key, p)
  }
  return {
    states,
    iOwePln: sumPln(iOwe),
    owedToMePln: sumPln(owedToMe),
    iOweCount: iOwe.length,
    owedToMeCount: owedToMe.length,
    people: [...people.values()].sort((a, b) => a.person.localeCompare(b.person)),
  }
}

export const settingsPlnRates = (s: Settings): PlnRates => ({ PLN: D(1), USD: D(s.rates.USD), EUR: D(s.rates.EUR) })
