import { D, Decimal } from '../lib/money'
import type { AppData, Category, Currency, Debt, ISODate, Transaction } from './types'
import { KIND_LABELS, METHOD_LABELS, type HistoryKind } from './defaults'

export interface HistoryAmount { currency: Currency; amount: Decimal }

export interface HistoryItem {
  key: string
  kind: HistoryKind
  date: ISODate
  createdAt: number
  title: string
  subtitle: string
  note: string
  categoryId?: string
  /** Wallet effects (signed). Empty for a debt that moved no money. */
  amounts: HistoryAmount[]
  /** Face value shown when there is no wallet effect (e.g. debt record). */
  faceValue?: HistoryAmount
  currencies: Currency[]
  ref: { type: 'tx'; tx: Transaction } | { type: 'debt'; debt: Debt }
}

export function buildHistory(data: Pick<AppData, 'transactions' | 'debts' | 'categories'>): HistoryItem[] {
  const cats = new Map<string, Category>(data.categories.map((c) => [c.id, c]))
  const debts = new Map(data.debts.map((d) => [d.id, d]))
  const items: HistoryItem[] = []

  for (const tx of data.transactions) {
    const base = { key: tx.id, kind: tx.kind as HistoryKind, date: tx.date, createdAt: tx.createdAt, note: tx.note, ref: { type: 'tx' as const, tx } }
    switch (tx.kind) {
      case 'income':
      case 'expense': {
        const cat = cats.get(tx.categoryId)
        const sign = tx.kind === 'income' ? 1 : -1
        items.push({
          ...base,
          title: tx.note || cat?.name || KIND_LABELS[tx.kind],
          subtitle: [cat?.name ?? 'Без категорії', `гаманець ${tx.currency}`, METHOD_LABELS[tx.method]].join(' · '),
          categoryId: tx.categoryId,
          amounts: [{ currency: tx.currency, amount: D(tx.amount).times(sign) }],
          currencies: [tx.currency],
        })
        break
      }
      case 'deposit':
      case 'withdrawal':
        items.push({
          ...base,
          title: tx.note || KIND_LABELS[tx.kind],
          subtitle: `${KIND_LABELS[tx.kind]} · гаманець ${tx.currency}`,
          amounts: [{ currency: tx.currency, amount: tx.kind === 'deposit' ? D(tx.amount) : D(tx.amount).negated() }],
          currencies: [tx.currency],
        })
        break
      case 'adjustment':
        items.push({
          ...base,
          title: tx.note || 'Коригування балансу',
          subtitle: `Ручне виправлення · гаманець ${tx.currency}`,
          amounts: [{ currency: tx.currency, amount: D(tx.delta) }],
          currencies: [tx.currency],
        })
        break
      case 'exchange':
        items.push({
          ...base,
          title: `${tx.fromCurrency} → ${tx.toCurrency}`,
          subtitle: [`Курс ${D(tx.rate).toDecimalPlaces(4).toString()}`, tx.location].filter(Boolean).join(' · '),
          amounts: [
            { currency: tx.fromCurrency, amount: D(tx.fromAmount).negated() },
            { currency: tx.toCurrency, amount: D(tx.toAmount) },
          ],
          currencies: [tx.fromCurrency, tx.toCurrency],
        })
        break
      case 'debt_payment': {
        const debt = debts.get(tx.debtId)
        const incoming = debt?.direction === 'owed_to_me'
        const cross = debt && debt.currency !== tx.walletCurrency
        items.push({
          ...base,
          title: debt ? (incoming ? `Мені повернули: ${debt.person}` : `Повернення боргу: ${debt.person}`) : 'Погашення боргу',
          subtitle: [
            `гаманець ${tx.walletCurrency}`,
            cross ? `${D(tx.debtAmount).toFixed(2)} ${debt!.currency} за курсом ${D(tx.rate).toDecimalPlaces(4).toString()}` : '',
          ].filter(Boolean).join(' · '),
          amounts: [{ currency: tx.walletCurrency, amount: incoming ? D(tx.walletAmount) : D(tx.walletAmount).negated() }],
          currencies: debt ? [...new Set([tx.walletCurrency, debt.currency])] : [tx.walletCurrency],
        })
        break
      }
    }
  }

  for (const debt of data.debts) {
    const o = debt.origin
    const amounts: HistoryAmount[] =
      o.type === 'wallet' ? [{ currency: o.currency, amount: debt.direction === 'i_owe' ? D(o.amount) : D(o.amount).negated() }] : []
    const how =
      o.type === 'wallet'
        ? debt.direction === 'i_owe' ? `Позичено в гаманець ${o.currency}` : `Позичено з гаманця ${o.currency}`
        : o.type === 'pnl'
          ? debt.direction === 'i_owe' ? `Враховано як витрату · ${cats.get(o.categoryId)?.name ?? ''}` : `Враховано як дохід · ${cats.get(o.categoryId)?.name ?? ''}`
          : 'Лише запис'
    items.push({
      key: `debt-${debt.id}`,
      kind: 'debt_created',
      date: debt.createdDate,
      createdAt: debt.createdAt,
      title: debt.direction === 'i_owe' ? `Мій борг: ${debt.person}` : `Борг мені: ${debt.person}`,
      subtitle: how,
      note: debt.description,
      categoryId: o.type === 'pnl' ? o.categoryId : undefined,
      amounts,
      faceValue: { currency: debt.currency, amount: D(debt.amount) },
      currencies: [...new Set([debt.currency, ...(o.type === 'wallet' ? [o.currency] : [])])],
      ref: { type: 'debt', debt },
    })
  }

  return items.sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
}
