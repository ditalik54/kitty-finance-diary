import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { useStore } from '../state/store'
import { computeBalances } from '../domain/ledger'
import { dueDateIn, plannedOverview, plannedState } from '../domain/planned'
import { makeBackup, parseBackup } from '../domain/backup'
import { describeChanges } from '../lib/telegram'
import type { PlannedExpense } from '../domain/types'

const S = () => useStore.getState()
const plan = (p: Partial<PlannedExpense>): PlannedExpense => ({
  id: 'p1', title: 'Оренда', amount: '1500.00', currency: 'PLN', categoryId: 'exp-groceries', method: 'transfer',
  repeat: 'monthly', day: 10, dueDate: '', note: '', createdAt: 1, updatedAt: 1, ...p,
})
const rates = { PLN: '1', USD: '4.00', EUR: '4.25' } as never

describe('planned expenses', () => {
  beforeAll(async () => {
    await S().init()
    await S().saveTransaction({ id: 'dep', kind: 'deposit', currency: 'PLN', amount: '2000.00', date: '2026-12-01', note: '', createdAt: 1, updatedAt: 1 })
  })

  it('monthly due date clamps to the last day of short months', () => {
    expect(dueDateIn(plan({ day: 31 }), '2027-02')).toBe('2027-02-28')
    expect(dueDateIn(plan({ day: 5 }), '2026-12')).toBe('2026-12-05')
    expect(dueDateIn(plan({ repeat: 'once', dueDate: '2026-12-20' }), '2026-12')).toBe('2026-12-20')
  })

  it('unpaid total sums open plans across currencies in PLN; overdue flagged', () => {
    const ov = plannedOverview({ planned: [plan({}), plan({ id: 'p2', repeat: 'once', amount: '10.00', currency: 'EUR', dueDate: '' })], transactions: [] }, rates, '2026-12-15')
    expect(ov.unpaidPln.toFixed(2)).toBe('1542.50')
    expect(ov.states[0].overdue).toBe(true)
    expect(ov.states[1].overdue).toBe(false)
  })

  it('pay takes the money from the wallet once per month, and a monthly plan reopens next month', async () => {
    await S().savePlanned(plan({}))
    const tx = await S().payPlanned('p1')
    expect(computeBalances(S().data).PLN.toFixed(2)).toBe('500.00')
    expect(tx.note).toBe('Оренда')
    const month = tx.date.slice(0, 7)
    expect(plannedState(S().data.planned[0], S().data.transactions, tx.date).paid?.id).toBe(tx.id)
    const [y, m] = month.split('-').map(Number)
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
    expect(plannedState(S().data.planned[0], S().data.transactions, next).paid).toBeNull()
  })

  it('pay is blocked when the wallet would go negative', async () => {
    await S().savePlanned(plan({ id: 'p3', title: 'Ноутбук', repeat: 'once', amount: '9000.00' }))
    await expect(S().payPlanned('p3')).rejects.toThrow()
    expect(computeBalances(S().data).PLN.toFixed(2)).toBe('500.00')
  })

  it('backup keeps planned expenses; old backups without them still load', () => {
    const back = parseBackup(JSON.stringify(makeBackup(S().data)))
    expect(back.planned.map((p) => p.id).sort()).toEqual(['p1', 'p3'])
    const old = JSON.parse(JSON.stringify(makeBackup(S().data)))
    delete old.data.planned
    expect(parseBackup(JSON.stringify(old)).planned).toEqual([])
  })

  it('Telegram notes mention planned changes', async () => {
    const before = S().data
    await S().deletePlanned('p3')
    expect(describeChanges(before, S().data)).toEqual(['Видалено заплановану витрату. Ноутбук — 9000.00 zł (одноразово)'])
  })
})

describe('overall balance check', () => {
  it('an expense may take one wallet below zero while the total stays positive', async () => {
    const { validateChange } = await import('../domain/ledger')
    const { defaultCategories, defaultSettings } = await import('../domain/defaults')
    const base = { transactions: [], debts: [], planned: [], categories: defaultCategories(1), settings: { ...defaultSettings(), rates: { USD: '4.00', EUR: '4.25' } } } as never as import('../domain/types').AppData
    const before = { ...base, transactions: [
      { id: 'd1', kind: 'deposit', currency: 'PLN', amount: '624.00', date: '2026-12-01', note: '', createdAt: 1, updatedAt: 1 },
      { id: 'd2', kind: 'deposit', currency: 'EUR', amount: '2097.00', date: '2026-12-01', note: '', createdAt: 1, updatedAt: 1 },
    ] } as never as import('../domain/types').AppData
    const exp = { id: 'e1', kind: 'expense', currency: 'PLN', amount: '984.00', rateToPln: '1', categoryId: 'x', method: 'card', details: '', date: '2026-12-02', note: '', createdAt: 2, updatedAt: 2 }
    const after = { ...before, transactions: [...before.transactions, exp] } as never as import('../domain/types').AppData
    expect(validateChange(before, after)).toBeNull()
    const huge = { ...before, transactions: [...before.transactions, { ...exp, amount: '99999.00' }] } as never as import('../domain/types').AppData
    expect(validateChange(before, huge)).toMatch(/загальному балансі/)
  })
})
