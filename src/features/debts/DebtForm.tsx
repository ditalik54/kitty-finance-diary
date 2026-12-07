import { showMeme } from '../../components/layout/MemeHost'
import { useState } from 'react'
import { Button, Field, Modal, Segmented, useFmt } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, parseAmount, toMoney, validateAmount } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { debtState } from '../../domain/ledger'
import type { Currency, Debt, DebtDirection, DebtOrigin } from '../../domain/types'

export function DebtForm({ debt, direction: dir0, onClose }: { debt?: Debt; direction?: DebtDirection; onClose(): void }) {
  const data = useStore((s) => s.data)
  const save = useStore((s) => s.saveDebt)
  const toast = useUi((s) => s.toast)
  const f = useFmt()
  const id = useRecordId(debt?.id)
  const [direction, setDirection] = useState<DebtDirection>(debt?.direction ?? dir0 ?? 'i_owe')
  const [person, setPerson] = useState(debt?.person ?? '')
  const [amount, setAmount] = useState(debt?.amount ?? '')
  const [currency, setCurrency] = useState<Currency>(debt?.currency ?? 'PLN')
  const [createdDate, setCreated] = useState(debt?.createdDate ?? today())
  const [dueRaw, setDue] = useState(debt?.dueDate ?? '')
  const [hasDue, setHasDue] = useState(!!debt?.dueDate)
  const dueDate = hasDue ? dueRaw : ''
  const [description, setDescription] = useState(debt?.description ?? '')
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  const repaid = debt ? debtState(debt, data.transactions).repaid : D(0)
  const people = [...new Set(data.debts.map((d) => d.person.trim()))].sort()

  const errs = {
    person: person.trim() ? null : 'Введіть ім’я',
    amount: validateAmount(amount),
    created: isValidISO(createdDate) ? null : 'Оберіть дату',
    due: dueDate && (!isValidISO(dueDate) || dueDate < createdDate) ? 'Дата повернення має бути після дати створення' : null,
  }

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errs).some(Boolean)) throw new Error('Перевірте виділені поля.')
      const total = parseAmount(amount)!
      if (repaid.greaterThan(total)) throw new Error(`Уже погашено ${f.money(repaid, currency)}, тож загальна сума не може бути меншою.`)
      if (debt && debt.currency !== currency && repaid.greaterThan(0)) throw new Error('Цей борг уже має погашення, тому його валюту змінити не можна.')
      // New debts are plain records. An existing debt keeps how it was created;
      // if its wallet amount simply mirrored the total, it follows the new total.
      let origin: DebtOrigin = debt?.origin ?? { type: 'none' }
      if (debt && origin.type === 'wallet' && origin.currency === debt.currency && origin.amount === debt.amount) {
        origin = { ...origin, currency, amount: toMoney(total) }
      }
      const now = Date.now()
      await save({
        id, direction, person: person.trim(), amount: toMoney(total), currency, createdDate, dueDate, description: description.trim(),
        origin, createdAt: debt?.createdAt ?? now, updatedAt: now,
      })
      toast(debt ? 'Борг оновлено' : 'Борг додано')
      if (!debt) showMeme('debt')
      onClose()
    })

  return (
    <Modal
      title={debt ? 'Редагувати борг' : 'Новий борг'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти борг'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Segmented ariaLabel="Напрям" value={direction} onChange={setDirection} options={[{ value: 'i_owe', label: 'Мій борг' }, { value: 'owed_to_me', label: 'Мені винні' }]} />
        <Field label={direction === 'i_owe' ? 'Кому ви винні?' : 'Хто вам винен?'} error={touched ? errs.person : null}>
          {(fid) => (
            <>
              <input id={fid} className="field" list="kitty-people" value={person} maxLength={60} placeholder="Людина або організація" onChange={(e) => setPerson(e.target.value)} aria-invalid={touched && !!errs.person} />
              <datalist id="kitty-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
            </>
          )}
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-muted">Валюта боргу</span>
          <CurrencyPicker label="Валюта боргу" value={currency} onChange={setCurrency} />
        </div>
        <Field label="Загальна сума боргу" error={touched ? errs.amount : null} hint={debt && repaid.greaterThan(0) ? `Уже погашено: ${f.money(repaid, currency)}` : undefined}>
          {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={touched && !!errs.amount} />}
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Створено" error={touched ? errs.created : null}>
            {(fid) => <input id={fid} type="date" className="field" value={createdDate} onChange={(e) => setCreated(e.target.value)} />}
          </Field>
          {hasDue ? (
            <Field label="Повернути до" error={touched ? errs.due : null} hint={<button type="button" className="text-rose font-semibold" onClick={() => setHasDue(false)}>Прибрати дату повернення</button>}>
              {(fid) => <input id={fid} type="date" className="field" value={dueRaw} min={createdDate || undefined} onChange={(e) => setDue(e.target.value)} />}
            </Field>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-semibold text-muted">Повернути до (необов’язково)</span>
              <button type="button" onClick={() => setHasDue(true)} className="field text-left text-muted border-dashed hover:text-rose hover:border-rose">
                + Додати дату повернення
              </button>
            </div>
          )}
        </div>
        <Field label="Опис">
          {(fid) => <input id={fid} className="field" value={description} maxLength={160} placeholder="За що цей борг?" onChange={(e) => setDescription(e.target.value)} />}
        </Field>

        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
