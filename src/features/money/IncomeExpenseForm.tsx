import { useMemo, useState } from 'react'
import { Button, Field, Modal, Segmented, useFmt } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, parseAmount, toMoney, toRate, validateAmount, validateRate } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { useBigAmountCheck } from '../protection/Lock'
import { computeBalances } from '../../domain/ledger'
import { METHOD_LABELS } from '../../domain/defaults'
import type { Currency, IncomeExpenseTx, PaymentMethod } from '../../domain/types'

export function IncomeExpenseForm({ mode: initialMode, tx, onClose }: { mode: 'income' | 'expense'; tx?: IncomeExpenseTx; onClose(): void }) {
  const data = useStore((s) => s.data)
  const save = useStore((s) => s.saveTransaction)
  const { open, toast } = useUi()
  const f = useFmt()
  const bigOk = useBigAmountCheck()
  const id = useRecordId(tx?.id)
  const [mode, setMode] = useState<'income' | 'expense'>(tx?.kind ?? initialMode)
  const [amount, setAmount] = useState(tx?.amount ?? '')
  const [currency, setCurrency] = useState<Currency>(tx?.currency ?? 'PLN')
  const [rate, setRate] = useState(tx && tx.currency !== 'PLN' ? tx.rateToPln : '')
  const [categoryId, setCategoryId] = useState(tx?.categoryId ?? '')
  const [date, setDate] = useState(tx?.date ?? today())
  const [note, setNote] = useState(tx?.note ?? '')
  const [method, setMethod] = useState<PaymentMethod>(tx?.method ?? 'card')
  const [details, setDetails] = useState(tx?.details ?? '')
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  const cats = data.categories.filter((c) => c.type === mode).sort((a, b) => a.createdAt - b.createdAt)
  const catId = cats.some((c) => c.id === categoryId) ? categoryId : ''
  const effectiveRate = currency === 'PLN' ? '1' : rate || data.settings.rates[currency]
  const balances = useMemo(() => computeBalances(data), [data])
  const available = balances[currency].plus(tx && tx.kind === 'expense' && tx.currency === currency ? D(tx.amount) : 0)

  const errors = {
    amount: validateAmount(amount),
    rate: currency === 'PLN' ? null : validateRate(effectiveRate),
    category: catId ? null : 'Оберіть категорію',
    date: isValidISO(date) ? null : 'Оберіть дату',
  }
  const parsed = parseAmount(amount)
  const plnPreview = parsed && !errors.rate ? parsed.times(parseAmount(effectiveRate) ?? 0) : null

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errors).some(Boolean)) throw new Error('Перевірте виділені поля.')
      if (mode === 'expense' && parsed!.greaterThan(available)) {
        throw new Error(`Недостатньо коштів у гаманці ${currency}. Доступно: ${f.money(available, currency)}.`)
      }
      if (mode === 'income' && (!tx || tx.amount !== toMoney(parsed!) || tx.currency !== currency) && !(await bigOk(parsed!, currency))) return
      const now = Date.now()
      const record: IncomeExpenseTx = {
        id, kind: mode, currency, amount: toMoney(parsed!), rateToPln: currency === 'PLN' ? '1' : toRate(parseAmount(effectiveRate)!),
        categoryId: catId, date, note: note.trim(), method, details: details.trim(), createdAt: tx?.createdAt ?? now, updatedAt: now,
        ...(tx?.scan ? { scan: { ...tx.scan, corrections: [...new Set([...tx.scan.corrections, 'edited'])] } } : {}),
      }
      await save(record)
      toast(tx ? 'Зміни збережено' : mode === 'income' ? 'Дохід додано' : 'Витрату додано')
      onClose()
    })

  return (
    <Modal
      title={tx ? (mode === 'income' ? 'Редагувати дохід' : 'Редагувати витрату') : mode === 'income' ? 'Новий дохід' : 'Нова витрата'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Segmented ariaLabel="Тип" value={mode} onChange={(m) => { setMode(m); setCategoryId('') }} options={[{ value: 'expense', label: 'Витрата' }, { value: 'income', label: 'Дохід' }]} />
        <Field label="Сума" error={touched ? errors.amount : null} hint={mode === 'expense' ? `Доступно в ${currency}: ${f.money(available, currency)}` : undefined}>
          {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={touched && !!errors.amount} autoComplete="off" />}
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-muted">Джерело оплати</span>
          <div className="flex flex-wrap gap-2 items-center">
            <CurrencyPicker value={currency} onChange={setCurrency} />
            <select className="field !w-auto flex-1 min-w-[140px]" aria-label="Спосіб оплати" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        {currency !== 'PLN' && (
          <Field label={`Курс: PLN за 1 ${currency}`} error={touched ? errors.rate : null} hint={plnPreview ? `У звітах: ${f.money(plnPreview, 'PLN')}` : 'Для звітів у PLN'}>
            {(fid) => <input id={fid} className="field num" inputMode="decimal" value={rate} placeholder={data.settings.rates[currency]} onChange={(e) => setRate(e.target.value)} />}
          </Field>
        )}
        <Field
          label="Категорія"
          error={touched ? errors.category : null}
          hint={<button type="button" className="text-rose font-semibold" onClick={() => open({ kind: 'categories' })}>Керувати категоріями</button>}
        >
          {(fid) => (
            <select id={fid} className="field" value={catId} onChange={(e) => setCategoryId(e.target.value)} aria-invalid={touched && !!errors.category}>
              <option value="">Оберіть…</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Дата" error={touched ? errors.date : null}>
            {(fid) => <input id={fid} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Опис">
            {(fid) => <input id={fid} className="field" value={note} maxLength={120} placeholder={mode === 'income' ? 'напр. Зарплата за грудень' : 'напр. Продукти на тиждень'} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
        <Field label="Додаткові деталі (необов’язково)">
          {(fid) => <textarea id={fid} className="field min-h-[72px]" value={details} maxLength={500} onChange={(e) => setDetails(e.target.value)} />}
        </Field>
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
