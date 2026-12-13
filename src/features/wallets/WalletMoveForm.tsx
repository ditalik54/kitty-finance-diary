import { useMemo, useState } from 'react'
import { Button, Field, Modal, Segmented, useFmt } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, parseAmount, toMoney, toRate, validateAmount } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { useBigAmountCheck } from '../protection/Lock'
import { computeBalances } from '../../domain/ledger'
import type { AdjustmentTx, Currency, WalletMoveTx } from '../../domain/types'

type Mode = 'deposit' | 'withdrawal' | 'adjustment'

export function WalletMoveForm({ mode: initialMode, currency: initialCurrency, tx, onClose }: { mode: Mode; currency: Currency; tx?: WalletMoveTx | AdjustmentTx; onClose(): void }) {
  const data = useStore((s) => s.data)
  const save = useStore((s) => s.saveTransaction)
  const toast = useUi((s) => s.toast)
  const f = useFmt()
  const bigOk = useBigAmountCheck()
  const id = useRecordId(tx?.id)
  const [mode, setMode] = useState<Mode>(tx?.kind ?? initialMode)
  const [currency, setCurrency] = useState<Currency>(tx?.currency ?? initialCurrency)
  const [amount, setAmount] = useState(tx && tx.kind !== 'adjustment' ? tx.amount : '')
  const [date, setDate] = useState(tx?.date ?? today())
  const [note, setNote] = useState(tx?.note ?? '')
  const [asExpense, setAsExpense] = useState(!tx)
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  // Balance of this wallet without the record being edited.
  const base = useMemo(() => {
    const without = tx ? { ...data, transactions: data.transactions.filter((t) => t.id !== tx.id) } : data
    return computeBalances(without)[currency]
  }, [data, tx, currency])

  const [target, setTarget] = useState(() => (tx?.kind === 'adjustment' ? base.plus(D(tx.delta)).toFixed(2) : ''))

  const parsed = parseAmount(mode === 'adjustment' ? target : amount)
  const err =
    mode === 'adjustment'
      ? validateAmount(target, { allowZero: true })
      : validateAmount(amount)
  const delta = mode === 'adjustment' && parsed ? parsed.minus(base) : null
  const dateErr = isValidISO(date) ? null : 'Оберіть дату'

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (err || dateErr) throw new Error('Перевірте виділені поля.')
      if (mode === 'withdrawal' && parsed!.greaterThan(base)) throw new Error(`У цьому гаманці лише ${f.money(base, currency)}.`)
      if (mode === 'adjustment' && delta!.isZero()) throw new Error('Новий баланс дорівнює поточному, коригувати нічого.')
      const added = mode === 'deposit' ? parsed! : mode === 'adjustment' ? delta! : null
      const changed = !tx || (tx.kind === 'adjustment' ? tx.delta !== toMoney(delta!) : tx.amount !== toMoney(parsed!))
      if (added && changed && !(await bigOk(added, currency))) return
      const now = Date.now()
      const common = { id, currency, date, note: note.trim(), createdAt: tx?.createdAt ?? now, updatedAt: now }
      if (mode === 'adjustment' && asExpense && !tx && delta!.isNegative()) {
        // Money that went on expenses nobody wrote down: one expense for the gap, so monthly spending stays honest.
        const cats = data.categories.filter((c) => c.type === 'expense')
        const cat = cats.find((c) => c.id === 'exp-other') ?? cats.find((c) => c.name === 'Інше') ?? cats[0]
        await save({
          ...common, kind: 'expense', amount: toMoney(delta!.negated()), note: note.trim() || 'Незаписані витрати',
          rateToPln: currency === 'PLN' ? '1' : toRate(data.settings.rates[currency]), categoryId: cat?.id ?? '', method: 'card',
          details: `Коригування балансу до ${f.money(parsed!, currency)}`,
        })
        toast('Записано незаписані витрати')
        onClose()
        return
      }
      if (mode === 'adjustment') await save({ ...common, kind: 'adjustment', delta: toMoney(delta!) })
      else await save({ ...common, kind: mode, amount: toMoney(parsed!) })
      toast(tx ? 'Зміни збережено' : mode === 'deposit' ? 'Кошти додано' : mode === 'withdrawal' ? 'Зняття записано' : 'Баланс скориговано')
      onClose()
    })

  const titles: Record<Mode, string> = { deposit: 'Додати кошти', withdrawal: 'Зняти кошти', adjustment: 'Скоригувати баланс' }

  return (
    <Modal
      title={tx ? `Редагування: ${titles[mode].toLowerCase()}` : titles[mode]}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <Segmented ariaLabel="Дія" value={mode} onChange={setMode} options={[{ value: 'deposit', label: 'Додати' }, { value: 'withdrawal', label: 'Зняти' }, { value: 'adjustment', label: 'Скоригувати' }]} />
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-muted">Гаманець</span>
          <CurrencyPicker value={currency} onChange={(c) => { setCurrency(c); setTarget('') }} />
        </div>
        <p className="text-[14px] text-muted">
          Поточний баланс <b className="text-ink num">{f.money(base, currency)}</b>
        </p>
        {mode === 'adjustment' ? (
          <Field
            label="Скільки зараз є насправді"
            error={touched ? err : null}
            hint={delta && !delta.isZero() ? `Буде записано коригування ${f.money(delta, currency, { sign: true })}` : 'Введіть баланс, який у вас насправді'}
          >
            {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} aria-invalid={touched && !!err} />}
          </Field>
        ) : (
          <Field label="Сума" error={touched ? err : null}>
            {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={touched && !!err} />}
          </Field>
        )}
        {mode === 'adjustment' && !tx && delta?.isNegative() && (
          <label className="flex items-start gap-3 rounded-2xl border border-line p-3.5 cursor-pointer">
            <input type="checkbox" className="mt-0.5 w-5 h-5 accent-[var(--rose)] flex-none" checked={asExpense} onChange={(e) => setAsExpense(e.target.checked)} />
            <span className="text-[14px]">
              <b className="block">Записати різницю як витрату</b>
              <span className="text-muted">«Незаписані витрати» {f.money(delta.negated(), currency)}: потрапить у витрати місяця та статистику.</span>
            </span>
          </label>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field label="Дата" error={touched ? dateErr : null}>
            {(fid) => <input id={fid} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Нотатка">
            {(fid) => <input id={fid} className="field" value={note} maxLength={120} placeholder={mode === 'deposit' ? 'напр. Переказ заощаджень' : mode === 'withdrawal' ? 'напр. Зняття готівки' : 'напр. Перерахунок готівки'} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        </div>
        {!(mode === 'adjustment' && !tx && delta?.isNegative() && asExpense) && <p className="text-[13px] text-faint">Поповнення, зняття та коригування змінюють лише гаманець. Вони не враховуються як доходи чи витрати.</p>}
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
