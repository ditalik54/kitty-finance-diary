import { useState } from 'react'
import { Button, Field, Modal, Segmented } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { parseAmount, toMoney, validateAmount } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { METHOD_LABELS } from '../../domain/defaults'
import type { Currency, PaymentMethod, PlannedExpense } from '../../domain/types'

export function PlannedForm({ plan, onClose }: { plan?: PlannedExpense; onClose(): void }) {
  const data = useStore((s) => s.data)
  const save = useStore((s) => s.savePlanned)
  const remove = useStore((s) => s.deletePlanned)
  const { open, toast, confirm } = useUi()
  const id = useRecordId(plan?.id)
  const [title, setTitle] = useState(plan?.title ?? '')
  const [amount, setAmount] = useState(plan?.amount ?? '')
  const [currency, setCurrency] = useState<Currency>(plan?.currency ?? 'PLN')
  const [repeat, setRepeat] = useState<PlannedExpense['repeat']>(plan?.repeat ?? 'monthly')
  const [day, setDay] = useState(String(plan?.day ?? new Date().getDate()))
  const [dueDate, setDueDate] = useState(plan?.dueDate ?? '')
  const [categoryId, setCategoryId] = useState(plan?.categoryId ?? '')
  const [method, setMethod] = useState<PaymentMethod>(plan?.method ?? 'card')
  const [note, setNote] = useState(plan?.note ?? '')
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  const cats = data.categories.filter((c) => c.type === 'expense').sort((a, b) => a.createdAt - b.createdAt)
  const catId = cats.some((c) => c.id === categoryId) ? categoryId : ''
  const dayN = Number(day)

  const errs = {
    title: title.trim() ? null : 'Введіть назву',
    amount: validateAmount(amount),
    category: catId ? null : 'Оберіть категорію',
    day: repeat === 'monthly' && !(Number.isInteger(dayN) && dayN >= 1 && dayN <= 31) ? 'День від 1 до 31' : null,
    due: repeat === 'once' && dueDate && !isValidISO(dueDate) ? 'Оберіть дату' : null,
  }

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errs).some(Boolean)) throw new Error('Перевірте виділені поля.')
      const now = Date.now()
      await save({
        id, title: title.trim(), amount: toMoney(parseAmount(amount)!), currency, categoryId: catId, method,
        repeat, day: repeat === 'monthly' ? dayN : 0, dueDate: repeat === 'once' ? dueDate : '', note: note.trim(),
        createdAt: plan?.createdAt ?? now, updatedAt: now,
      })
      toast(plan ? 'Заплановану витрату оновлено' : 'Заплановану витрату додано')
      onClose()
    })

  return (
    <Modal
      title={plan ? 'Редагувати заплановану витрату' : 'Запланована витрата'}
      onClose={onClose}
      footer={
        <>
          {plan ? <Button variant="ghost" className="mr-auto !text-[#c0476a]" onClick={() => run(async () => {
            if (!(await confirm({ title: 'Видалити заплановану витрату?', message: 'Уже зроблені оплати залишаться в історії.', confirmLabel: 'Видалити', danger: true }))) return
            await remove(plan.id)
            toast('Заплановану витрату видалено')
            onClose()
          })}>Видалити</Button> : <Button variant="ghost" onClick={onClose}>Скасувати</Button>}
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Segmented ariaLabel="Як часто" value={repeat} onChange={setRepeat} options={[{ value: 'monthly', label: 'Обов’язкова щомісяця' }, { value: 'once', label: 'Одноразова' }]} />
        <Field label="Назва" error={touched ? errs.title : null}>
          {(fid) => <input id={fid} className="field" value={title} maxLength={80} placeholder={repeat === 'monthly' ? 'напр. Оренда, Інтернет, Спортзал' : 'напр. Подарунок мамі'} onChange={(e) => setTitle(e.target.value)} aria-invalid={touched && !!errs.title} />}
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-muted">Гаманець</span>
          <CurrencyPicker value={currency} onChange={setCurrency} />
        </div>
        <Field label="Сума" error={touched ? errs.amount : null}>
          {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={touched && !!errs.amount} />}
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
          {repeat === 'monthly' ? (
            <Field label="День оплати щомісяця" error={touched ? errs.day : null} hint="Для коротших місяців — останній день">
              {(fid) => <input id={fid} className="field num" inputMode="numeric" value={day} maxLength={2} onChange={(e) => setDay(e.target.value.replace(/\D/g, ''))} aria-invalid={touched && !!errs.day} />}
            </Field>
          ) : (
            <Field label="Сплатити до (необов’язково)" error={touched ? errs.due : null} hint={dueDate ? <button type="button" className="text-rose font-semibold" onClick={() => setDueDate('')}>Прибрати дату</button> : undefined}>
              {(fid) => <input id={fid} type="date" className="field" value={dueDate} min={plan ? undefined : today()} onChange={(e) => setDueDate(e.target.value)} />}
            </Field>
          )}
          <Field label="Спосіб оплати">
            {(fid) => (
              <select id={fid} className="field" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
          </Field>
        </div>
        <Field
          label="Категорія"
          error={touched ? errs.category : null}
          hint={<button type="button" className="text-rose font-semibold" onClick={() => open({ kind: 'categories' })}>Керувати категоріями</button>}
        >
          {(fid) => (
            <select id={fid} className="field" value={catId} onChange={(e) => setCategoryId(e.target.value)} aria-invalid={touched && !!errs.category}>
              <option value="">Оберіть…</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </Field>
        <Field label="Нотатка (необов’язково)">
          {(fid) => <input id={fid} className="field" value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
