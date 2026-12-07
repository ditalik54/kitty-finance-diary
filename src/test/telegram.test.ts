import { describe, expect, it } from 'vitest'
import { buildStatsText, money, type Summary } from '../../supabase/functions/kitty-bot/stats'
import { buildBackup, buildSummary, describeChanges, onlyRatesChanged } from '../lib/telegram'
import { parseBackup } from '../domain/backup'
import { defaultCategories, defaultSettings } from '../domain/defaults'
import type { AppData, Debt, Transaction } from '../domain/types'

const base = (): AppData => ({ transactions: [], debts: [], categories: defaultCategories(1), settings: { ...defaultSettings(), rates: { USD: '4.00', EUR: '4.30' }, ratesDate: '2026-12-07' } })
const tx = (t: Partial<Transaction> & { kind: Transaction['kind'] }): Transaction => ({ id: Math.random().toString(36).slice(2), date: '2026-12-07', note: '', createdAt: 1, updatedAt: 1, ...t } as Transaction)
const debt = (d: Partial<Debt>): Debt => ({ id: Math.random().toString(36).slice(2), direction: 'i_owe', person: 'Оля', amount: '100', currency: 'PLN', createdDate: '2026-12-01', dueDate: '', description: '', origin: { type: 'none' }, createdAt: 1, updatedAt: 1, ...d })

describe('Telegram integration', () => {
  const data = base()
  data.transactions = [
    tx({ kind: 'deposit', currency: 'PLN', amount: '1000.50' }),
    tx({ kind: 'deposit', currency: 'EUR', amount: '200' }),
    tx({ kind: 'expense', currency: 'PLN', amount: '0.30', rateToPln: '1', categoryId: data.categories.find((c) => c.type === 'expense')!.id, method: 'card', details: '' }),
  ]
  const owe = debt({ person: 'Оля', amount: '150', currency: 'PLN' })
  data.debts = [owe, debt({ person: 'Марк', amount: '20', currency: 'EUR', direction: 'owed_to_me' }), debt({ person: 'Іра', amount: '10', currency: 'USD', direction: 'owed_to_me' })]
  data.transactions.push(tx({ kind: 'debt_payment', debtId: owe.id, walletCurrency: 'PLN', walletAmount: '50', debtAmount: '50', rate: '1' }))

  it('summary has balances per currency and open debts per person', () => {
    const s = buildSummary(data)
    expect(s.balances).toEqual({ PLN: '950.20', EUR: '200.00', USD: '0.00' })
    expect(s.iOwe).toEqual([{ person: 'Оля', currency: 'PLN', amount: '100.00' }])
    expect(s.owedToMe).toEqual([{ person: 'Іра', currency: 'USD', amount: '10.00' }, { person: 'Марк', currency: 'EUR', amount: '20.00' }])
  })

  it('stats text: plain text, 0.00 for an empty currency, TOTAL converted to PLN with dated rates', () => {
    const s: Summary = buildSummary(data)
    const text = buildStatsText(s, { EUR: 4.25, USD: 4.0, date: '2026-12-07' }, new Date('2026-12-07T20:30:00Z'), new Date('2026-12-07T20:29:00Z'), 'Europe/Warsaw')
    expect(text.split('\n').slice(0, 9)).toEqual([
      'MY FINANCE', 'АКТУАЛЬНІ ДАНІ', 'Дата: 07.12.2026', 'Час: 21:30', 'БАЛАНС:',
      'PLN: 950.20 zł', 'EUR: 200.00 €', 'USD: 0.00 $',
      'TOTAL: 1 800.20 zł', // 950.20 + 200 × 4.25, never 950.20 + 200
    ])
    expect(text).toContain('Курси NBP від 07.12.2026')
    expect(text).toContain('Я ВИНЕН:\nОля — 100.00 zł\nМЕНІ ВИННІ:\nІра — 10.00 $\nМарк — 20.00 €')
    expect(text).toContain('Загальна сума моїх боргів: 100.00 zł')
    expect(text).toContain('Загальна сума боргів переді мною: 125.00 zł') // 10×4 + 20×4.25
    expect(text).toContain('Остання синхронізація: 07.12.2026 21:29')
    expect(text).not.toMatch(/<[a-z]|\*\*|\|/) // no HTML, markdown or tables
  })

  it('money format', () => {
    expect(money(0)).toBe('0.00')
    expect(money(123456789)).toBe('1 234 567.89')
    expect(money(-5)).toBe('-0.05')
  })

  it('backup is a restorable JSON file with date and time in its name and no PIN hash', () => {
    const d = { ...data, settings: { ...data.settings, lock: { salt: 'aa', hash: 'bb' } } }
    const { file, filename } = buildBackup(d, new Date(2026, 11, 7, 22, 5, 9))
    expect(filename).toBe('kitty-backup-2026-12-07_22-05-09.json')
    expect(file.createdAt).toBe(new Date(2026, 11, 7, 22, 5, 9).toISOString())
    expect(JSON.stringify(file)).not.toContain('"bb"')
    const restored = parseBackup(JSON.stringify({ ...file, owner: 'x' }))
    expect(restored.transactions).toHaveLength(data.transactions.length)
    expect(restored.debts).toHaveLength(3)
    expect(restored.categories).toHaveLength(data.categories.length)
    expect(restored.settings.rates).toEqual({ USD: '4.00', EUR: '4.30' })
  })

  it('describes changes in plain text and ignores a pure rate refresh', () => {
    const after = { ...data, transactions: [...data.transactions, tx({ kind: 'exchange', fromCurrency: 'EUR', fromAmount: '100', toCurrency: 'PLN', toAmount: '430', rate: '4.3', location: '' })] }
    expect(describeChanges(data, after)).toEqual(['Обмін: 100.00 € → 430.00 zł'])
    const gone = { ...data, debts: data.debts.slice(1) }
    expect(describeChanges(data, gone)).toEqual(['Видалено борг. Я винен: Оля — 150.00 zł'])
    const rates = { ...data, settings: { ...data.settings, rates: { USD: '4.1', EUR: '4.4' }, ratesDate: '2026-12-08', updatedAt: 5 } }
    expect(onlyRatesChanged(data, rates)).toBe(true)
    expect(onlyRatesChanged(data, { ...rates, settings: { ...rates.settings, monthlyBudget: '10' } })).toBe(false)
  })
})
