import { useMemo, useState } from 'react'
import { ArrowDownUp } from 'lucide-react'
import { Button, Field, IconButton, Modal, useFmt } from '../../components/ui'
import { CurrencyPicker, FormError, useRecordId, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, convert, formatNumber, parseAmount, toMoney, toRate, validateAmount, validateRate } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { computeBalances } from '../../domain/ledger'
import { settingsPlnRates } from '../../domain/reports'
import type { Currency, ExchangeTx } from '../../domain/types'
import { usefulGuess, type ReceiptGuess } from '../../domain/receipt'
import { ReceiptScanButton } from './ReceiptScan'

export function ExchangeForm({ tx, from: f0, to: t0, prefill, onClose }: { tx?: ExchangeTx; from?: Currency; to?: Currency; prefill?: ReceiptGuess; onClose(): void }) {
  const data = useStore((s) => s.data)
  const save = useStore((s) => s.saveTransaction)
  const toast = useUi((s) => s.toast)
  const f = useFmt()
  const id = useRecordId(tx?.id)
  const [from, setFrom] = useState<Currency>(tx?.fromCurrency ?? prefill?.from ?? f0 ?? 'USD')
  const [to, setTo] = useState<Currency>(tx?.toCurrency ?? prefill?.to ?? t0 ?? 'PLN')
  const [sold, setSold] = useState(tx?.fromAmount ?? prefill?.sold ?? '')
  const [received, setReceived] = useState(tx?.toAmount ?? prefill?.received ?? '')
  const [rate, setRate] = useState(tx?.rate ?? prefill?.rate ?? '')
  const [date, setDate] = useState(tx?.date ?? (prefill?.date && prefill.date <= today() ? prefill.date : today()))
  const [location, setLocation] = useState(tx?.location ?? prefill?.location ?? '')
  const [scanned, setScanned] = useState<ReceiptGuess | null>(prefill && usefulGuess(prefill) ? prefill : null)

  const applyScan = (g: ReceiptGuess) => {
    if (!usefulGuess(g)) return
    if (g.from) setFrom(g.from)
    if (g.to) setTo(g.to)
    setSold(g.sold ?? '')
    setReceived(g.received ?? '')
    setRate(g.rate ?? '')
    if (g.date && g.date <= today()) setDate(g.date)
    if (g.location && !location) setLocation(g.location)
    setScanned(g)
  }
  const [note, setNote] = useState(tx?.note ?? '')
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  const available = useMemo(() => {
    const without = tx ? { ...data, transactions: data.transactions.filter((t) => t.id !== tx.id) } : data
    return computeBalances(without)[from]
  }, [data, tx, from])

  // Rate = received / sold, recalculated whenever either amount changes.
  const recalcRate = (s: string, r: string) => {
    const a = parseAmount(s), b = parseAmount(r)
    if (a && b && a.greaterThan(0) && b.greaterThan(0)) setRate(toRate(b.dividedBy(a)))
  }
  // Editing the rate by hand recalculates the received amount.
  const onRate = (v: string) => {
    setRate(v)
    const a = parseAmount(sold), r = parseAmount(v)
    if (a && r && r.greaterThan(0)) setReceived(toMoney(a.times(r)))
  }

  const swap = () => {
    setFrom(to); setTo(from); setSold(received); setReceived(sold)
    const r = parseAmount(rate)
    if (r && r.greaterThan(0)) setRate(toRate(D(1).dividedBy(r)))
  }

  const errs = {
    pair: from === to ? 'Оберіть дві різні валюти' : null,
    sold: validateAmount(sold),
    received: validateAmount(received),
    rate: validateRate(rate),
    date: isValidISO(date) ? null : 'Оберіть дату',
  }
  const pSold = parseAmount(sold), pRec = parseAmount(received), pRate = parseAmount(rate)
  // Consistency between the stored amounts and the rate (rate is rounded to 6 places).
  const mismatch = pSold && pRec && pRate && pSold.times(pRate).minus(pRec).abs().greaterThan(D('0.01').plus(pSold.times('0.000001')))

  // Value check at the reference rates: a typo can't silently create money.
  const refRates = settingsPlnRates(data.settings)
  const soldPln = pSold ? convert(pSold, from, 'PLN', refRates) : null
  const recPln = pRec ? convert(pRec, to, 'PLN', refRates) : null
  const drift = soldPln && recPln && soldPln.greaterThan(0) ? recPln.minus(soldPln).dividedBy(soldPln).toNumber() : 0
  const inverse = pRate && pRate.greaterThan(0) ? D(1).dividedBy(pRate) : null

  const submit = () =>
    run(async () => {
      setTouched(true)
      if (Object.values(errs).some(Boolean)) throw new Error('Перевірте виділені поля.')
      if (mismatch) throw new Error('Курс не відповідає сумам. Змініть отриману суму або курс, щоб вони збігалися.')
      if (pSold!.greaterThan(available)) throw new Error(`У гаманці ${from} лише ${f.money(available, from)}.`)
      if (drift > 0.25) throw new Error(`Отримана сума на ${Math.round(drift * 100)}% дорожча за продану за вашими довідковими курсами. Перевірте суми або оновіть курси в Налаштуваннях.`)
      const now = Date.now()
      await save({
        id, kind: 'exchange', fromCurrency: from, toCurrency: to, fromAmount: toMoney(pSold!), toAmount: toMoney(pRec!),
        rate: toRate(pRate!), date, location: location.trim(), note: note.trim(), createdAt: tx?.createdAt ?? now, updatedAt: now,
      })
      toast(tx ? 'Обмін оновлено' : 'Обмін записано')
      onClose()
    })

  return (
    <Modal
      title={tx ? 'Редагувати обмін' : 'Записати обмін'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Скасувати</Button>
          <Button variant="primary" onClick={submit} disabled={saving}>{saving ? 'Збереження…' : 'Зберегти обмін'}</Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        {!tx && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] text-muted">{scanned ? '' : 'Можна заповнити з фото чеку з кантора.'}</span>
            <ReceiptScanButton label={scanned ? 'Інше фото' : 'Заповнити з фото чеку'} onResult={applyScan} />
          </div>
        )}
        {scanned && (
          <p className={'rounded-2xl px-4 py-3 text-[13.5px] ' + (scanned.consistent ? 'bg-blush-soft text-rose' : 'bg-[#fbe9d7] text-[#8a4f17] dark:bg-[#4a3420] dark:text-[#f3c48f]')}>
            {scanned.consistent
              ? 'Заповнено з фото: суми й курс збігаються. Перевірте напрям обміну і збережіть.'
              : 'Заповнено з фото частково. Перевірте суми й курс: щось могло прочитатися неточно.'}
          </p>
        )}
        <div className="rounded-3xl bg-surface-2 border border-line p-4 grid gap-3">
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold text-muted">Продана валюта</span>
            <CurrencyPicker label="Продана валюта" value={from} onChange={(c) => { setFrom(c); if (c === to) setTo(from) }} />
          </div>
          <Field label="Продана сума" error={touched ? errs.sold : null} hint={`Доступно: ${f.money(available, from)}`}>
            {(fid) => <input id={fid} className="field num text-[18px] font-semibold" inputMode="decimal" placeholder="500,00" value={sold} onChange={(e) => { setSold(e.target.value); recalcRate(e.target.value, received) }} aria-invalid={touched && !!errs.sold} />}
          </Field>
          <div className="flex justify-center -my-1">
            <IconButton label="Поміняти валюти місцями" onClick={swap} className="bg-surface border border-line"><ArrowDownUp size={18} /></IconButton>
          </div>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-semibold text-muted">Отримана валюта</span>
            <CurrencyPicker label="Отримана валюта" value={to} onChange={(c) => { setTo(c); if (c === from) setFrom(to) }} />
          </div>
          <Field label="Отримана сума" error={touched ? errs.received : null}>
            {(fid) => <input id={fid} className="field num text-[18px] font-semibold" inputMode="decimal" placeholder="1980,00" value={received} onChange={(e) => { setReceived(e.target.value); recalcRate(sold, e.target.value) }} aria-invalid={touched && !!errs.received} />}
          </Field>
        </div>
        {touched && errs.pair && <p className="text-[13px] text-[#c0476a]">{errs.pair}</p>}
        <Field
          label={`Курс обміну (${to} за 1 ${from})`}
          error={touched ? errs.rate : null}
          hint={inverse ? `Розраховано як отримано ÷ продано. 1 ${from} = ${formatNumber(pRate!, f.locale, 6)} ${to} · 1 ${to} = ${formatNumber(inverse, f.locale, 6)} ${from}` : 'Розраховується автоматично із сум, або введіть свій'}
        >
          {(fid) => <input id={fid} className="field num" inputMode="decimal" value={rate} onChange={(e) => onRate(e.target.value)} aria-invalid={touched && !!errs.rate} />}
        </Field>
        {Math.abs(drift) > 0.08 && !errs.sold && !errs.received && (
          <p className="text-[13px] text-warn">
            Цей курс на {Math.round(Math.abs(drift) * 100)}% {drift > 0 ? 'кращий' : 'гірший'} за ваші довідкові курси. Перевірте суми.
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Дата" error={touched ? errs.date : null}>
            {(fid) => <input id={fid} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Місце обміну (необов’язково)">
            {(fid) => <input id={fid} className="field" value={location} maxLength={80} placeholder="напр. Кантор біля вокзалу" onChange={(e) => setLocation(e.target.value)} />}
          </Field>
        </div>
        <Field label="Нотатка (необов’язково)">
          {(fid) => <input id={fid} className="field" value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <p className="text-[13px] text-faint">Обмін переміщує гроші між вашими гаманцями. Він ніколи не враховується як дохід чи витрата.</p>
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}
