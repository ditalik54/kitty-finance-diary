import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { useStore, __resetStoreForTests } from '../state/store'
import { computeBalances, debtState } from '../domain/ledger'
import { displayRates, exchangeAverages, periodSummary, pnlItems, totalIn } from '../domain/reports'
import { historyCsv, makeBackup, parseBackup } from '../domain/backup'
import { parseAmount } from '../lib/money'
import { presetRange, today } from '../lib/dates'
import type { Transaction } from '../domain/types'

const S = () => useStore.getState()
const bal = () => {
  const b = computeBalances(S().data)
  return { PLN: b.PLN.toFixed(2), USD: b.USD.toFixed(2), EUR: b.EUR.toFixed(2) }
}
let n = 0
const base = () => ({ id: `t${++n}`, date: today(), note: '', createdAt: Date.now() + n, updatedAt: Date.now() + n })

describe('Kitty Finance Diary — spec scenarios', () => {
  beforeAll(async () => {
    await S().init()
  })

  it('starts empty with default categories persisted', () => {
    expect(S().storageKind).toBe('indexeddb')
    expect(S().data.categories.filter((c) => c.type === 'expense').map((c) => c.name)).toContain('Ресторани та їжа')
    expect(bal()).toEqual({ PLN: '0.00', USD: '0.00', EUR: '0.00' })
  })

  it('adds money to all three wallets', async () => {
    await S().saveTransaction({ ...base(), id: 'dep-pln', kind: 'deposit', currency: 'PLN', amount: '1000.10' })
    await S().saveTransaction({ ...base(), id: 'dep-usd', kind: 'deposit', currency: 'USD', amount: '800.00' })
    await S().saveTransaction({ ...base(), id: 'dep-eur', kind: 'deposit', currency: 'EUR', amount: '300.20' })
    expect(bal()).toEqual({ PLN: '1000.10', USD: '800.00', EUR: '300.20' })
  })

  it('records income and expenses with exact decimals and blocks overspending', async () => {
    await S().saveTransaction({ ...base(), id: 'inc1', kind: 'income', currency: 'PLN', amount: '0.20', rateToPln: '1', categoryId: 'inc-salary', method: 'transfer', details: '' })
    await S().saveTransaction({ ...base(), id: 'exp1', kind: 'expense', currency: 'PLN', amount: '0.10', rateToPln: '1', categoryId: 'exp-groceries', method: 'card', details: '' })
    expect(bal().PLN).toBe('1000.20') // 1000.10 + 0.20 - 0.10, no float drift
    await expect(
      S().saveTransaction({ ...base(), kind: 'expense', currency: 'EUR', amount: '9999.00', rateToPln: '4.25', categoryId: 'exp-shopping', method: 'card', details: '' }),
    ).rejects.toThrow(/Недостатньо коштів на загальному балансі/)
    expect(bal().EUR).toBe('300.20')
  })

  it('exchanges USD into PLN: 500 USD -> 1980 PLN at 3.96, not income', async () => {
    const before = periodSummary(pnlItems(S().data), presetRange('month'), S().data.categories)
    await S().saveTransaction({ ...base(), id: 'ex-usd', kind: 'exchange', fromCurrency: 'USD', fromAmount: '500.00', toCurrency: 'PLN', toAmount: '1980.00', rate: '3.96', location: '' })
    expect(bal()).toEqual({ PLN: '2980.20', USD: '300.00', EUR: '300.20' })
    const after = periodSummary(pnlItems(S().data), presetRange('month'), S().data.categories)
    expect(after.income.toFixed(2)).toBe(before.income.toFixed(2))
    expect(after.expense.toFixed(2)).toBe(before.expense.toFixed(2))
    expect(exchangeAverages(S().data.transactions).USD.sell?.toFixed(4)).toBe('3.9600')
  })

  it('exchanges EUR into PLN and computes averages', async () => {
    await S().saveTransaction({ ...base(), id: 'ex-eur', kind: 'exchange', fromCurrency: 'EUR', fromAmount: '100.00', toCurrency: 'PLN', toAmount: '426.00', rate: '4.26', location: 'Kantor' })
    expect(bal()).toEqual({ PLN: '3406.20', USD: '300.00', EUR: '200.20' })
    await expect(
      S().saveTransaction({ ...base(), kind: 'exchange', fromCurrency: 'EUR', fromAmount: '500.00', toCurrency: 'PLN', toAmount: '2130.00', rate: '4.26', location: '' }),
    ).rejects.toThrow(/гаманці EUR/)
  })

  it('an exchange at the reference rate leaves the total unchanged', async () => {
    await S().updateSettings({ rates: { USD: '4.00', EUR: '4.25' }, displayRateSource: 'manual' })
    const t0 = totalIn(computeBalances(S().data), displayRates(S().data).rates, 'PLN')
    await S().saveTransaction({ ...base(), id: 'ex-ref', kind: 'exchange', fromCurrency: 'PLN', fromAmount: '400.00', toCurrency: 'USD', toAmount: '100.00', rate: '0.25', location: '' })
    const t1 = totalIn(computeBalances(S().data), displayRates(S().data).rates, 'PLN')
    expect(t1.toFixed(2)).toBe(t0.toFixed(2))
    expect(exchangeAverages(S().data.transactions).USD.buy?.toFixed(2)).toBe('4.00')
    await S().deleteTransaction('ex-ref')
  })

  it('creates a debt, repays partially, rejects over-repayment, then repays fully', async () => {
    await S().saveDebt({
      id: 'debt-anna', direction: 'i_owe', person: 'Anna', amount: '600.00', currency: 'PLN', createdDate: today(), dueDate: '',
      description: 'Borrowed', origin: { type: 'wallet', currency: 'PLN', amount: '600.00' }, createdAt: Date.now(), updatedAt: Date.now(),
    })
    expect(bal().PLN).toBe('4006.20') // borrowed money arrived
    await S().saveTransaction({ ...base(), id: 'pay1', kind: 'debt_payment', debtId: 'debt-anna', walletCurrency: 'PLN', walletAmount: '250.00', debtAmount: '250.00', rate: '1' })
    let st = debtState(S().data.debts.find((d) => d.id === 'debt-anna')!, S().data.transactions)
    expect(st.remaining.toFixed(2)).toBe('350.00')
    expect(st.status).toBe('active')
    expect(bal().PLN).toBe('3756.20')
    await expect(
      S().saveTransaction({ ...base(), kind: 'debt_payment', debtId: 'debt-anna', walletCurrency: 'PLN', walletAmount: '400.00', debtAmount: '400.00', rate: '1' }),
    ).rejects.toThrow(/перевищили б суму боргу/)
    await S().saveTransaction({ ...base(), id: 'pay2', kind: 'debt_payment', debtId: 'debt-anna', walletCurrency: 'PLN', walletAmount: '350.00', debtAmount: '350.00', rate: '1' })
    st = debtState(S().data.debts.find((d) => d.id === 'debt-anna')!, S().data.transactions)
    expect(st.status).toBe('paid')
    expect(st.progress).toBe(1)
    // repayments are not expenses
    const sum = periodSummary(pnlItems(S().data), presetRange('month'), S().data.categories)
    expect(sum.expense.toFixed(2)).toBe('0.10')
  })

  it('repays a EUR debt from the PLN wallet with an explicit rate', async () => {
    await S().saveDebt({
      id: 'debt-eur', direction: 'i_owe', person: 'Lena', amount: '100.00', currency: 'EUR', createdDate: today(), dueDate: '',
      description: 'Concert', origin: { type: 'pnl', categoryId: 'exp-entertainment', rateToPln: '4.25' }, createdAt: Date.now(), updatedAt: Date.now(),
    })
    // counted once as an expense
    let sum = periodSummary(pnlItems(S().data), presetRange('month'), S().data.categories)
    expect(sum.expense.toFixed(2)).toBe('425.10')
    await S().saveTransaction({ ...base(), id: 'pay-eur', kind: 'debt_payment', debtId: 'debt-eur', walletCurrency: 'PLN', walletAmount: '214.00', debtAmount: '50.00', rate: '4.28' })
    expect(bal().PLN).toBe('3192.20')
    const st = debtState(S().data.debts.find((d) => d.id === 'debt-eur')!, S().data.transactions)
    expect(st.remaining.toFixed(2)).toBe('50.00')
    expect(st.debt.currency).toBe('EUR')
    sum = periodSummary(pnlItems(S().data), presetRange('month'), S().data.categories)
    expect(sum.expense.toFixed(2)).toBe('425.10') // repayment not double-counted
  })

  it('edits and deletes transactions, recalculating balances and blocking negative results', async () => {
    const exp = S().data.transactions.find((t) => t.id === 'exp1') as Extract<Transaction, { kind: 'expense' }>
    await S().saveTransaction({ ...exp, amount: '100.10' })
    expect(bal().PLN).toBe('3092.20')
    await S().saveTransaction({ ...(S().data.transactions.find((t) => t.id === "ex-usd") as Extract<Transaction, { kind: "exchange" }>), fromAmount: '400.00', toAmount: '1584.00', rate: '3.96' } as Transaction)
    expect(bal()).toMatchObject({ PLN: '2696.20', USD: '400.00' })
    // an expense bigger than all wallets together is refused
    await expect(S().saveTransaction({ ...exp, amount: '99999.00' })).rejects.toThrow(/загальному балансі/)
    expect(bal().PLN).toBe('2696.20')
    await S().deleteTransaction('exp1')
    expect(bal().PLN).toBe('2796.30')
    // deleting a debt removes its repayments too
    await S().deleteDebt('debt-eur')
    expect(S().data.transactions.some((t) => t.id === 'pay-eur')).toBe(false)
    expect(bal().PLN).toBe('3010.30')
  })

  it('keeps everything after a reload (fresh IndexedDB connection)', async () => {
    const snapshot = JSON.stringify({ tx: S().data.transactions.length, debts: S().data.debts.length, b: bal() })
    __resetStoreForTests()
    useStore.setState({ ready: false, data: { transactions: [], debts: [], categories: [], settings: S().data.settings } })
    await S().init()
    expect(JSON.stringify({ tx: S().data.transactions.length, debts: S().data.debts.length, b: bal() })).toBe(snapshot)
    expect(S().data.settings.rates.USD).toBe('4.00')
  })

  it('backs up, restores and exports CSV', async () => {
    const json = JSON.stringify(makeBackup(S().data))
    const before = bal()
    await S().eraseAll()
    expect(bal()).toEqual({ PLN: '0.00', USD: '0.00', EUR: '0.00' })
    await S().restore(parseBackup(json))
    expect(bal()).toEqual(before)
    const csv = historyCsv(S().data)
    expect(csv.split('\r\n')[0]).toContain('"Дата","Тип"')
    expect(csv).toContain('Обмін валют')
    expect(() => parseBackup('{"app":"other"}')).toThrow()
  })

  it('parses amounts typed in Polish and English formats', () => {
    expect(parseAmount('1 980,50')?.toFixed(2)).toBe('1980.50')
    expect(parseAmount('1,980.50')?.toFixed(2)).toBe('1980.50')
    expect(parseAmount('1.980,50')?.toFixed(2)).toBe('1980.50')
    expect(parseAmount('abc')).toBeNull()
  })
})

describe('legacy English category names', () => {
  it('are renamed to Ukrainian on load', async () => {
    const { IndexedDbAdapter } = await import('../storage/indexeddb')
    const a = await IndexedDbAdapter.open('legacy-test')
    await a.replaceAll({ transactions: [], debts: [], categories: [{ id: 'exp-groceries', name: 'Groceries', type: 'expense', color: '#000', createdAt: 1 }, { id: 'x', name: 'Groceries', type: 'expense', color: '#000', createdAt: 2 }], settings: S().data.settings })
    __resetStoreForTests()
    await S().init(a)
    expect(S().data.categories.map((c) => c.name)).toEqual(['Продукти', 'Groceries', 'Рахунки', 'Подорожі'])
  })
})

describe('salary', () => {
  it('records bank (PLN) and cash (EUR) salary with exact time, edits and deletes correctly', async () => {
    const { IndexedDbAdapter } = await import('../storage/indexeddb')
    const { isSalary } = await import('../domain/salary')
    __resetStoreForTests()
    await S().init(await IndexedDbAdapter.open('salary-test'))
    await expect(S().recordSalary('bank')).rejects.toThrow(/суму/)
    await S().updateSettings({ salaryBank: '6500.00', salaryCash: '400.00' })
    const a = await S().recordSalary('bank')
    const b = await S().recordSalary('cash')
    await S().recordSalary('cash')
    expect(bal()).toEqual({ PLN: '6500.00', USD: '0.00', EUR: '800.00' })
    expect(a.currency).toBe('PLN')
    expect(b.currency).toBe('EUR')
    expect(b.categoryId).toBe('inc-salary')
    expect(a.salary?.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
    expect(a.salary?.at.slice(0, 10)).toBe(today())
    expect(a.salary?.userId).toBeTruthy()
    expect(new Set(S().data.transactions.map((t) => t.id)).size).toBe(3)

    // A new fixed amount affects only future records.
    await S().updateSettings({ salaryBank: '7000.00' })
    expect(S().data.transactions.find((t) => t.id === a.id)).toMatchObject({ amount: '6500.00' })
    await S().recordSalary('bank')
    expect(bal().PLN).toBe('13500.00')

    // Editing an old record never changes the configured amount.
    await S().saveTransaction({ ...a, amount: '6000.00' })
    expect(S().data.settings.salaryBank).toBe('7000.00')
    expect(bal().PLN).toBe('13000.00')

    // Deleting reverses its effect on the wallet.
    await S().deleteTransaction(b.id)
    expect(bal().EUR).toBe('400.00')

    // Counted once as income in reports, EUR converted to PLN at the recorded rate.
    const s = periodSummary(pnlItems(S().data), presetRange('month'), S().data.categories)
    const eurRate = Number(S().data.settings.rates.EUR)
    expect(s.income.toFixed(2)).toBe((13000 + 400 * eurRate).toFixed(2))
    expect(S().data.transactions.filter(isSalary)).toHaveLength(3)

    // Survives a backup round-trip.
    expect(parseBackup(JSON.stringify(makeBackup(S().data))).transactions.filter(isSalary)).toHaveLength(3)
  })
})

describe('protection', () => {
  it('undoes the last change and blocks changes while the PIN lock is closed', async () => {
    const { IndexedDbAdapter } = await import('../storage/indexeddb')
    const { setUnlockPrompt } = await import('../state/store')
    __resetStoreForTests()
    await S().init(await IndexedDbAdapter.open('protect-test'))
    await S().saveTransaction({ ...base(), id: 'p1', kind: 'deposit', currency: 'PLN', amount: '100.00' })
    await S().saveTransaction({ ...base(), id: 'p2', kind: 'deposit', currency: 'PLN', amount: '5000.00' })
    await S().undoLast()
    expect(bal().PLN).toBe('100.00')
    await S().saveTransaction({ ...base(), id: 'p1', kind: 'deposit', currency: 'PLN', amount: '150.00', createdAt: 1 })
    await S().undoLast()
    expect(S().data.transactions.find((t) => t.id === 'p1')).toMatchObject({ amount: '100.00' })
    await S().deleteTransaction('p1')
    await S().undoLast()
    expect(bal().PLN).toBe('100.00')

    await S().setPin('1234')
    useStoreReset()
    let asked = 0
    setUnlockPrompt(async () => { asked++; return false })
    await expect(S().saveTransaction({ ...base(), kind: 'deposit', currency: 'PLN', amount: '1.00' })).rejects.toThrow(/заблоковано/)
    await expect(S().recordSalary('bank')).rejects.toThrow(/заблоковано/)
    expect(asked).toBe(2)
    expect(bal().PLN).toBe('100.00')
    expect(await S().unlock('0000')).toBe(false)
    expect(await S().unlock('1234')).toBe(true)
    await S().saveTransaction({ ...base(), kind: 'deposit', currency: 'PLN', amount: '1.00' })
    expect(bal().PLN).toBe('101.00')
    // Rate refreshes and other system writes never ask for the PIN.
    useStoreReset()
    await S().resetPin()
    expect(S().data.settings.lock.hash).toBe('')
    setUnlockPrompt(null)
  })
})

function useStoreReset() {
  useStore.setState({ unlockedUntil: 0 })
}

describe('receipt parsing', async () => {
  const { parseReceipt } = await import('../domain/receipt')
  it('reads a Polish kantor receipt where you sell USD', () => {
    const g = parseReceipt(`KANTOR WYMIANY WALUT "EURO-DOLAR"
ul. Marszałkowska 10, Warszawa
NIP 525-000-00-00
Data: 05.12.2026 14:32
KUPNO
Waluta: USD
Ilość: 500,00 USD
Kurs: 3,9850
Wartość: 1 992,50 PLN
Do wypłaty: 1 992,50 PLN`)
    expect(g).toMatchObject({ from: 'USD', to: 'PLN', sold: '500.00', received: '1992.50', rate: '3.985', date: '2026-12-05', consistent: true })
    expect(g.location).toMatch(/KANTOR/)
  })
  it('reads a receipt where you buy EUR with PLN', () => {
    const g = parseReceipt(`Kantor Centrum
2026-12-07
SPRZEDAŻ EUR
Kwota 200.00 EUR
Kurs 4.2700
Do zapłaty 854.00 PLN`)
    expect(g).toMatchObject({ from: 'PLN', to: 'EUR', sold: '854.00', received: '200.00', consistent: true })
    expect(Number(g.rate)).toBeCloseTo(1 / 4.27, 5)
  })
  it('survives OCR slips like O for 0', () => {
    const g = parseReceipt(`KUPNO EUR 1OO,OO
KURS 4,2O5O
PLN 42O,5O`)
    expect(g).toMatchObject({ from: 'EUR', to: 'PLN', sold: '100.00', received: '420.50', consistent: true })
  })
  it('falls back to labelled values when the maths does not add up', () => {
    const g = parseReceipt(`KUPNO USD 300,00
KURS 3,9000
DO WYPŁATY 1 100,00 PLN`)
    expect(g).toMatchObject({ from: 'USD', to: 'PLN', sold: '300.00', received: '1100.00', rate: '3.9', consistent: false })
  })
})

describe('expense scanner', async () => {
  const { parseExpenseText, maskSensitive } = await import('../domain/expenseScan')
  const { suggestCategory } = await import('../domain/categorize')
  const { findDuplicates, pairKey } = await import('../domain/duplicates')
  const { defaultCategories } = await import('../domain/defaults')
  const cats = defaultCategories()
  const now = new Date(2026, 11, 7)

  const RECEIPT = `JERONIMO MARTINS POLSKA S.A.
Biedronka nr 1234
ul. Prosta 5, Warszawa
NIP 779-10-11-327
PARAGON FISKALNY
Mleko 3,2% 1L 2 x3,49 6,98 C
Chleb razowy 1 x4,99 4,99 C
Szampon Elseve 1 x18,99 18,99 A
Banany 1,25 kg x 5,99 7,49 C
Jabłka 1 x7,45 7,45 C
SPRZEDAŻ OPODATKOWANA A 18,99
PTU A 23% 3,55
SUMA PTU 3,90
SUMA PLN 45,90
Karta płatnicza 45,90
04.12.2026 18:42
Nr paragonu: 58213`

  const BANK = `Historia
Płatność kartą
-45,90 PLN
BIEDRONKA 1234 WARSZAWA
4 gru 2026, 18:43
Karta •••• 1234
Numer transakcji: TX88431
Status: Zaksięgowana`

  it('reads a Polish receipt', () => {
    const r = parseExpenseText(RECEIPT, 'receipt', now)
    expect(r).toMatchObject({ merchant: 'Biedronka', total: '45.90', currency: 'PLN', date: '2026-12-04', time: '18:42', vat: '3.90', method: 'card', receiptNo: '58213' })
    expect(r.confidence.currency).toBe('high')
    expect(r.items.map((i) => i.amount)).toEqual(['6.98', '4.99', '18.99', '7.49', '7.45'])
    expect(suggestCategory(r.merchant, cats)).toBe('exp-groceries')
  })

  it('reads a bank screenshot and never assumes PLN', () => {
    const r = parseExpenseText(BANK, 'bank', now)
    expect(r).toMatchObject({ merchant: 'Biedronka', total: '45.90', currency: 'PLN', date: '2026-12-04', time: '18:43', txRef: 'TX88431', method: 'card' })
    const eur = parseExpenseText(`Płatność kartą\n-30,00 EUR\nLIDL BERLIN\n02.12.2026`, 'bank', now)
    expect(eur).toMatchObject({ total: '30.00', currency: 'EUR', merchant: 'Lidl' })
    const none = parseExpenseText(`Płatność\n-12,50\nSKLEP U ANI\n02.12.2026`, 'bank', now)
    expect(none.currency).toBe('')
    expect(none.confidence.currency).toBe('missing')
  })

  it('masks card numbers and CVV', () => {
    const m = maskSensitive('Karta 4111 1111 1111 1234 CVV 123 i 5500-0000-0000-0004')
    expect(m).not.toMatch(/4111|5500/)
    expect(m).toMatch(/•••• 1234/)
    expect(m).toMatch(/CVV •••/)
    expect(maskSensitive('Karta 4111 1111 111 1234')).toBe('Karta •••• 1234')
  })

  const existing = (over: Record<string, unknown>) => ({
    id: 'e1', kind: 'expense' as const, currency: 'PLN' as const, amount: '45.90', rateToPln: '1', categoryId: 'exp-groceries', method: 'card' as const,
    details: '', note: 'Biedronka', date: '2026-12-04', createdAt: 1, updatedAt: 1, ...over,
  })
  const q = { amount: '45.90', currency: 'PLN', merchant: 'BIEDRONKA 1234 WARSZAWA', date: '2026-12-04', time: '18:43', receiptNo: '', txRef: 'TX88431', method: 'card', docHash: 'bank1' }
  const scanOf = (o: Record<string, unknown>) => ({ docType: 'receipt', docId: '', docHash: 'r1', merchant: 'Biedronka', time: '18:42', receiptNo: '58213', txRef: '', vat: '', total: '45.90', groupId: 'g1', ocrText: '', corrections: [], duplicateCheck: { level: 'none', against: [], decision: 'new' }, ...o })

  it('scenario A: receipt saved, later bank screenshot → high confidence duplicate', () => {
    const tx = existing({ scan: scanOf({}) })
    const d = findDuplicates(q, [tx as never])
    expect(d[0].level).toBe('high')
    expect(d[0].reasons.join(' ')).toMatch(/сума/)
  })

  it('scenario B: bank first, then receipt — works in reverse', () => {
    const tx = existing({ note: 'BIEDRONKA 1234 WARSZAWA', scan: scanOf({ docType: 'bank', docHash: 'bank1', merchant: 'BIEDRONKA 1234 WARSZAWA', time: '18:43', receiptNo: '', txRef: 'TX88431', groupId: 'g2' }) })
    const d = findDuplicates({ ...q, merchant: 'Biedronka', time: '18:42', txRef: '', receiptNo: '58213', docHash: 'r1' }, [tx as never])
    expect(['high', 'medium']).toContain(d[0].level)
  })

  it('scenario C: two purchases with the same amount, store and day but different time/receipt → not high', () => {
    const tx = existing({ scan: scanOf({ time: '09:05', receiptNo: '11111' }) })
    const d = findDuplicates({ ...q, docType: 'receipt', time: '19:30', receiptNo: '22222', txRef: '' } as never, [tx as never])
    expect(d[0].level).toBe('medium') // the user is asked, nothing is merged or blocked
  })

  it('a manual expense with the same amount and date only is at most medium', () => {
    const d = findDuplicates({ ...q, merchant: '', txRef: '', time: '' }, [existing({ note: '' }) as never])
    expect(d.every((x) => x.level !== 'high')).toBe(true)
  })

  it('the same file twice is always high, and dismissed pairs are not repeated', () => {
    const tx = existing({ scan: scanOf({ docHash: 'same' }) })
    expect(findDuplicates({ ...q, docHash: 'same' }, [tx as never])[0].level).toBe('high')
    expect(findDuplicates({ ...q, docHash: 'bank1' }, [tx as never], new Set([pairKey('bank1', 'g1')]))).toHaveLength(0)
  })
})
