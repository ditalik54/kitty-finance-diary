import { useState } from 'react'
import { Button, Field, Modal, Segmented, useFmt, cx } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, parseAmount, toMoney, toRate, validateAmount, validateRate } from '../../lib/money'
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
  const [dueDate, setDue] = useState(debt?.dueDate ?? '')
  const [description, setDescription] = useState(debt?.description ?? '')
  const [originType, setOriginType] = useState<DebtOrigin['type']>(debt?.origin.type ?? 'none')
  const [walletCur, setWalletCur] = useState<Currency>(debt?.origin.type === 'wallet' ? debt.origin.currency : debt?.currency ?? 'PLN')
  const [walletAmount, setWalletAmount] = useState(debt?.origin.type === 'wallet' ? debt.origin.amount : '')
  const [categoryId, setCategoryId] = useState(debt?.origin.type === 'pnl' ? debt.origin.categoryId : '')
  const [pnlRate, setPnlRate] = useState(debt?.origin.type === 'pnl' && debt.currency !== 'PLN' ? debt.origin.rateToPln : '')
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  const repaid = debt ? debtState(debt, data.transactions).repaid : D(0)
  const people = [...new Set(data.debts.map((d) => d.person.trim()))].sort()
  const catType = direction === 'i_owe' ? 'expense' : 'income'
  const cats = data.categories.filter((c) => c.type === catType)
  const sameCur = walletCur === currency
  const effWalletAmount = sameCur ? amount : walletAmount
  const effPnlRate = currency === 'PLN' ? '1' : pnlRate || data.settings.rates[currency]

  const errs = {
    person: person.trim() ? null : 'Введіть ім’я',
    amount: validateAmount(amount),
    created: isValidISO(createdDate) ? null : 'Оберіть дату',
    due: dueDate && (!isValidISO(dueDate) || dueDate < createdDate) ? 'Дата повернення має бути після дати створення' : null,
    wallet: originType === 'wallet' ? validateAmount(effWalletAmount) : null,
    category: originType === 'pnl' && !cats.some((c) => c.id === categoryId) ? 'Оберіть категорію' : null,
    rate: originType === 'pnl' && currency !== 'PLN' ? validateRate(effPnlRate) : null,
  }

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errs).some(Boolean)) throw new Error('Перевірте виділені поля.')
      const total = parseAmount(amount)!
      if (repaid.greaterThan(total)) throw new Error(`Уже погашено ${f.money(repaid, currency)}, тож загальна сума не може бути меншою.`)
      if (debt && debt.currency !== currency && repaid.greaterThan(0)) throw new Error('Цей борг уже має погашення, тому його валюту змінити не можна.')
      let origin: DebtOrigin = { type: 'none' }
      if (originType === 'wallet') origin = { type: 'wallet', currency: walletCur, amount: toMoney(parseAmount(effWalletAmount)!) }
      if (originType === 'pnl') origin = { type: 'pnl', categoryId, rateToPln: currency === 'PLN' ? '1' : toRate(parseAmount(effPnlRate)!) }
      const now = Date.now()
      await save({
        id, direction, person: person.trim(), amount: toMoney(total), currency, createdDate, dueDate, description: description.trim(),
        origin, createdAt: debt?.createdAt ?? now, updatedAt: now,
      })
      toast(debt ? 'Борг оновлено' : 'Борг додано')
      onClose()
    })

  const originOptions: { value: DebtOrigin['type']; label: string; text: string }[] =
    direction === 'i_owe'
      ? [
          { value: 'wallet', label: 'Гроші отримано в борг', text: 'Додає позичені гроші в гаманець.' },
          { value: 'pnl', label: 'Покупка в борг', text: 'Один раз враховується як витрата зараз. Погашення не враховуються повторно.' },
          { value: 'none', label: 'Лише запис', text: 'Без змін у гаманці та без витрати.' },
        ]
      : [
          { value: 'wallet', label: 'Гроші позичено з гаманця', text: 'Списує позичені гроші з гаманця.' },
          { value: 'pnl', label: 'Мені винні за роботу чи продаж', text: 'Один раз враховується як дохід зараз. Погашення не враховуються повторно.' },
          { value: 'none', label: 'Лише запис', text: 'Без змін у гаманці та без доходу.' },
        ]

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
        <Segmented ariaLabel="Напрям" value={direction} onChange={(d) => { setDirection(d); setCategoryId('') }} options={[{ value: 'i_owe', label: 'Мій борг' }, { value: 'owed_to_me', label: 'Мені винні' }]} />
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
          <CurrencyPicker label="Валюта боргу" value={currency} onChange={(c) => { setCurrency(c); if (originType === 'wallet' && !walletAmount) setWalletCur(c) }} />
        </div>
        <Field label="Загальна сума боргу" error={touched ? errs.amount : null} hint={debt && repaid.greaterThan(0) ? `Уже погашено: ${f.money(repaid, currency)}` : undefined}>
          {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={touched && !!errs.amount} />}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Створено" error={touched ? errs.created : null}>
            {(fid) => <input id={fid} type="date" className="field" value={createdDate} onChange={(e) => setCreated(e.target.value)} />}
          </Field>
          <Field label="Повернути до (необов’язково)" error={touched ? errs.due : null}>
            {(fid) => <input id={fid} type="date" className="field" value={dueDate} onChange={(e) => setDue(e.target.value)} />}
          </Field>
        </div>
        <Field label="Опис">
          {(fid) => <input id={fid} className="field" value={description} maxLength={160} placeholder="За що цей борг?" onChange={(e) => setDescription(e.target.value)} />}
        </Field>

        <fieldset className="grid gap-2">
          <legend className="text-[13px] font-semibold text-muted mb-1.5">Як виник цей борг?</legend>
          {originOptions.map((o) => (
            <label key={o.value} className={cx('flex gap-3 items-start rounded-2xl border px-4 py-3 cursor-pointer transition-colors', originType === o.value ? 'border-rose bg-blush-soft' : 'border-line')}>
              <input type="radio" name="origin" className="mt-1 accent-[var(--rose)]" checked={originType === o.value} onChange={() => setOriginType(o.value)} />
              <span>
                <span className="block font-semibold text-[14.5px]">{o.label}</span>
                <span className="block text-[13px] text-muted">{o.text}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {originType === 'wallet' && (
          <div className="grid gap-3 rounded-2xl bg-surface-2 p-4">
            <div className="grid gap-1.5">
              <span className="text-[13px] font-semibold text-muted">{direction === 'i_owe' ? 'Гаманець, куди надійшли гроші' : 'Гаманець, з якого видано'}</span>
              <CurrencyPicker value={walletCur} onChange={setWalletCur} />
            </div>
            {!sameCur && (
              <Field label={`Сума в ${walletCur}`} error={touched ? errs.wallet : null}>
                {(fid) => <input id={fid} className="field num" inputMode="decimal" value={walletAmount} onChange={(e) => setWalletAmount(e.target.value)} />}
              </Field>
            )}
            {sameCur && touched && errs.wallet && <p className="text-[13px] text-[#c0476a]">{errs.wallet}</p>}
          </div>
        )}
        {originType === 'pnl' && (
          <div className="grid gap-3 rounded-2xl bg-surface-2 p-4">
            <Field label={catType === 'expense' ? 'Категорія витрат' : 'Категорія доходів'} error={touched ? errs.category : null}>
              {(fid) => (
                <select id={fid} className="field" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Оберіть…</option>
                  {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </Field>
            {currency !== 'PLN' && (
              <Field label={`Курс: PLN за 1 ${currency}`} error={touched ? errs.rate : null}>
                {(fid) => <input id={fid} className="field num" inputMode="decimal" value={pnlRate} placeholder={data.settings.rates[currency]} onChange={(e) => setPnlRate(e.target.value)} />}
              </Field>
            )}
          </div>
        )}
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
