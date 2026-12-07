import { useState } from 'react'
import { Lock } from 'lucide-react'
import { Button, Field, Modal, useFmt } from '../../components/ui'
import { FormError, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { parseAmount, toMoney, validateAmount } from '../../lib/money'
import { isValidISO, restamp, stampTime } from '../../lib/dates'
import { useBigAmountCheck } from '../protection/Lock'
import { SALARY_LABELS, isSalary } from '../../domain/salary'
import { SALARY_CURRENCY, type IncomeExpenseTx, type SalaryType } from '../../domain/types'

function LockedCurrency({ type }: { type: SalaryType }) {
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted">
      <Lock size={14} className="text-faint" />
      Валюта: <span className="font-semibold text-ink">{SALARY_CURRENCY[type]}</span> (не змінюється)
    </div>
  )
}

/** Sets the fixed amount that the salary button records from now on. */
export function SalaryAmountForm({ type, onClose }: { type: SalaryType; onClose(): void }) {
  const settings = useStore((s) => s.data.settings)
  const update = useStore((s) => s.updateSettings)
  const toast = useUi((s) => s.toast)
  const f = useFmt()
  const current = type === 'bank' ? settings.salaryBank : settings.salaryCash
  const [amount, setAmount] = useState(current)
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()
  const err = validateAmount(amount)
  const currency = SALARY_CURRENCY[type]
  const bigOk = useBigAmountCheck()

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (err) throw new Error(err)
      const value = toMoney(parseAmount(amount)!)
      if (value !== current && !(await bigOk(parseAmount(amount)!, currency))) return
      await update(type === 'bank' ? { salaryBank: value } : { salaryCash: value })
      toast(`Нова сума: ${f.money(value, currency)}`)
      onClose()
    })

  return (
    <Modal
      title={type === 'bank' ? 'Зарплата на карту' : 'Зарплата готівкою'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти суму'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Field label={`Фіксована сума, ${currency}`} error={touched ? err : null} hint="Нова сума діятиме для наступних записів. Старі записи не зміняться.">
          {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" aria-invalid={touched && !!err} />}
        </Field>
        <LockedCurrency type={type} />
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}

/** Edits one recorded salary payment. Never touches the configured fixed amount. */
export function SalaryEditForm({ tx, onClose }: { tx: IncomeExpenseTx; onClose(): void }) {
  const save = useStore((s) => s.saveTransaction)
  const toast = useUi((s) => s.toast)
  const meta = isSalary(tx) ? tx.salary : null
  const type: SalaryType = meta?.type ?? (tx.currency === 'EUR' ? 'cash' : 'bank')
  const [amount, setAmount] = useState(tx.amount)
  const [date, setDate] = useState(tx.date)
  const [time, setTime] = useState(meta ? stampTime(meta.at) : '12:00')
  const [note, setNote] = useState(tx.note)
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()
  const bigOk = useBigAmountCheck()
  const errors = {
    amount: validateAmount(amount),
    date: isValidISO(date) ? null : 'Оберіть дату',
    time: /^\d{2}:\d{2}$/.test(time) ? null : 'Оберіть час',
  }

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errors).some(Boolean)) throw new Error('Перевірте виділені поля.')
      const at = restamp(date, time, meta?.at)
      if (toMoney(parseAmount(amount)!) !== tx.amount && !(await bigOk(parseAmount(amount)!, tx.currency))) return
      await save({
        ...tx,
        amount: toMoney(parseAmount(amount)!),
        date,
        note: note.trim() || SALARY_LABELS[type],
        salary: { source: 'salary', type, at, userId: meta?.userId ?? '' },
      })
      toast('Зміни збережено')
      onClose()
    })

  return (
    <Modal
      title="Редагувати зарплату"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p className="text-[13px] text-muted">{SALARY_LABELS[type]}. Зміна цього запису не змінює фіксовану суму зарплати.</p>
        <Field label={`Сума, ${tx.currency}`} error={touched ? errors.amount : null}>
          {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />}
        </Field>
        <LockedCurrency type={type} />
        <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field label="Дата" error={touched ? errors.date : null}>
            {(fid) => <input id={fid} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Час" error={touched ? errors.time : null}>
            {(fid) => <input id={fid} type="time" className="field" value={time} onChange={(e) => setTime(e.target.value)} />}
          </Field>
        </div>
        <Field label="Опис">
          {(fid) => <input id={fid} className="field" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
