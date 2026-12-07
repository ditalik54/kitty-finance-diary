import { showMeme } from '../../components/layout/MemeHost'
import { useMemo, useState } from 'react'
import { Button, Field, Modal, Progress, useFmt } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, convert, formatNumber, parseAmount, toMoney, toRate, validateAmount, validateRate } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { computeBalances, debtState } from '../../domain/ledger'
import { settingsPlnRates } from '../../domain/reports'
import type { Currency, DebtPaymentTx } from '../../domain/types'

export function RepayForm({ debtId: d0, tx, onClose }: { debtId?: string; tx?: DebtPaymentTx; onClose(): void }) {
  const data = useStore((s) => s.data)
  const save = useStore((s) => s.saveTransaction)
  const toast = useUi((s) => s.toast)
  const f = useFmt()
  const id = useRecordId(tx?.id)

  // Everything is computed as if the payment being edited did not exist yet.
  const without = useMemo(() => (tx ? { ...data, transactions: data.transactions.filter((t) => t.id !== tx.id) } : data), [data, tx])
  const states = useMemo(() => without.debts.map((d) => debtState(d, without.transactions)), [without])
  const choices = states.filter((s) => s.status !== 'paid' || s.debt.id === (tx?.debtId ?? d0)).sort((a, b) => a.debt.person.localeCompare(b.debt.person))
  const balances = useMemo(() => computeBalances(without), [without])

  const [debtId, setDebtId] = useState(tx?.debtId ?? d0 ?? choices[0]?.debt.id ?? '')
  const st = states.find((s) => s.debt.id === debtId)
  const debt = st?.debt
  const [amount, setAmount] = useState(tx?.debtAmount ?? '')
  const [wallet, setWallet] = useState<Currency>(tx?.walletCurrency ?? debt?.currency ?? 'PLN')
  const [walletAmount, setWalletAmount] = useState(tx && tx.walletCurrency !== debt?.currency ? tx.walletAmount : '')
  const [rate, setRate] = useState(tx && tx.walletCurrency !== debt?.currency ? tx.rate : '')
  const [date, setDate] = useState(tx?.date ?? today())
  const [note, setNote] = useState(tx?.note ?? '')
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  const incoming = debt?.direction === 'owed_to_me'
  const cross = !!debt && wallet !== debt.currency
  const defaultRate = debt ? toRate(convert(1, debt.currency, wallet, settingsPlnRates(data.settings))) : '1'

  const pAmount = parseAmount(amount)
  const onAmount = (v: string) => {
    setAmount(v)
    const a = parseAmount(v), r = parseAmount(rate || defaultRate)
    if (cross && a && r) setWalletAmount(toMoney(a.times(r)))
  }
  const onWalletAmount = (v: string) => {
    setWalletAmount(v)
    const a = parseAmount(amount), w = parseAmount(v)
    if (a && w && a.greaterThan(0) && w.greaterThan(0)) setRate(toRate(w.dividedBy(a)))
  }
  const onRate = (v: string) => {
    setRate(v)
    const a = parseAmount(amount), r = parseAmount(v)
    if (a && r && r.greaterThan(0)) setWalletAmount(toMoney(a.times(r)))
  }
  const pickWallet = (c: Currency) => {
    setWallet(c)
    setRate('')
    if (debt && c !== debt.currency && pAmount) {
      const r = convert(1, debt.currency, c, settingsPlnRates(data.settings))
      setWalletAmount(toMoney(pAmount.times(r)))
    } else setWalletAmount('')
  }

  const effWalletAmount = cross ? walletAmount : amount
  const effRate = cross ? rate || (parseAmount(walletAmount) && pAmount && pAmount.greaterThan(0) ? toRate(parseAmount(walletAmount)!.dividedBy(pAmount)) : defaultRate) : '1'
  const errs = {
    debt: debt ? null : 'Оберіть борг',
    amount: validateAmount(amount),
    walletAmount: cross ? validateAmount(walletAmount) : null,
    rate: cross ? validateRate(effRate) : null,
    date: isValidISO(date) ? null : 'Оберіть дату',
  }

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errs).some(Boolean)) throw new Error('Перевірте виділені поля.')
      if (pAmount!.greaterThan(st!.remaining)) throw new Error(`Залишок боргу лише ${f.money(st!.remaining, debt!.currency)}.`)
      const wAmt = parseAmount(effWalletAmount)!
      if (!incoming && wAmt.greaterThan(balances[wallet])) throw new Error(`Недостатньо коштів у гаманці ${wallet}. Доступно: ${f.money(balances[wallet], wallet)}.`)
      const now = Date.now()
      await save({
        id, kind: 'debt_payment', debtId: debt!.id, walletCurrency: wallet, walletAmount: toMoney(wAmt), debtAmount: toMoney(pAmount!),
        rate: cross ? toRate(parseAmount(effRate)!) : '1', date, note: note.trim(), createdAt: tx?.createdAt ?? now, updatedAt: now,
      })
      const left = st!.remaining.minus(pAmount!)
      toast(left.isZero() ? `Повністю погашено. Борг «${debt!.person}» закрито.` : tx ? 'Погашення оновлено' : 'Погашення записано')
      if (!tx) showMeme('repay')
      onClose()
    })

  return (
    <Modal
      title={tx ? 'Редагувати погашення' : 'Погасити борг'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving || !choices.length}>{saving ? 'Збереження…' : 'Підтвердити погашення'}</Button>
        </>
      }
    >
      {!choices.length ? (
        <p className="text-muted py-6 text-center">Немає відкритих боргів для погашення.</p>
      ) : (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <Field label="1. Борг" error={touched ? errs.debt : null}>
            {(fid) => (
              <select id={fid} className="field" value={debtId} onChange={(e) => { setDebtId(e.target.value); const s = states.find((x) => x.debt.id === e.target.value); if (s) { setWallet(s.debt.currency); setWalletAmount(''); setRate('') } }}>
                {choices.map((s) => (
                  <option key={s.debt.id} value={s.debt.id}>
                    {s.debt.direction === 'i_owe' ? 'Мій борг' : 'Мені винні'} · {s.debt.person} · залишок {f.money(s.remaining, s.debt.currency)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {st && (
            <div className="rounded-2xl bg-surface-2 p-4 grid gap-2">
              <div className="flex justify-between text-[14px]"><span className="text-muted">Залишок</span><b className="num">{f.money(st.remaining, st.debt.currency)}</b></div>
              <Progress value={st.progress} />
              <button type="button" className="justify-self-start text-[13px] font-semibold text-rose" onClick={() => onAmount(st.remaining.toFixed(2))}>Погасити весь залишок</button>
            </div>
          )}
          <Field label={`2. Сума погашення${debt ? ` (${debt.currency})` : ''}`} error={touched ? errs.amount : null}>
            {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => onAmount(e.target.value)} aria-invalid={touched && !!errs.amount} />}
          </Field>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold text-muted">3. {incoming ? 'Гаманець для зарахування' : 'Оплатити з гаманця'}</span>
            <CurrencyPicker value={wallet} onChange={pickWallet} />
            {!incoming && <span className="text-[13px] text-faint">Доступно: {f.money(balances[wallet], wallet)}</span>}
          </div>
          {cross && debt && (
            <div className="grid sm:grid-cols-2 gap-4 rounded-2xl bg-surface-2 p-4">
              <Field label={`${incoming ? 'Отримана сума' : 'Списана сума'} (${wallet})`} error={touched ? errs.walletAmount : null}>
                {(fid) => <input id={fid} className="field num" inputMode="decimal" value={walletAmount} onChange={(e) => onWalletAmount(e.target.value)} />}
              </Field>
              <Field label={`Курс (${wallet} за 1 ${debt.currency})`} error={touched ? errs.rate : null} hint={parseAmount(effRate) ? `1 ${debt.currency} = ${formatNumber(D(effRate), f.locale, 6)} ${wallet}` : undefined}>
                {(fid) => <input id={fid} className="field num" inputMode="decimal" value={rate} placeholder={defaultRate} onChange={(e) => onRate(e.target.value)} />}
              </Field>
              <p className="sm:col-span-2 text-[13px] text-muted">Борг залишається в {debt.currency}. Курс і сума в {wallet} зберігаються разом із цим погашенням.</p>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="4. Дата платежу" error={touched ? errs.date : null}>
              {(fid) => <input id={fid} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            <Field label="5. Нотатка (необов’язково)">
              {(fid) => <input id={fid} className="field" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />}
            </Field>
          </div>
          <p className="text-[13px] text-faint">Погашення переміщують гроші та зменшують борг. Вони ніколи не враховуються як доходи чи витрати.</p>
          <button type="submit" hidden />
        </form>
      )}
      <FormError error={error} />
    </Modal>
  )
}
