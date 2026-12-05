import { useEffect, useState } from 'react'
import { Lock, LockOpen, ShieldCheck } from 'lucide-react'
import { Button, Field, IconButton, Modal, useFmt } from '../../components/ui'
import { FormError, useSubmit } from '../common'
import { setUnlockPrompt, useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, convert, parseAmount, toMoney, validateAmount, type Decimal } from '../../lib/money'
import { settingsPlnRates } from '../../domain/reports'
import type { Currency } from '../../domain/types'

/** Re-renders every few seconds so the lock state follows the clock. */
function useLocked() {
  const hash = useStore((s) => s.data.settings.lock?.hash)
  const until = useStore((s) => s.unlockedUntil)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])
  return { enabled: !!hash, locked: !!hash && now > until }
}

function PinInput({ value, onChange, label, autoFocus }: { value: string; onChange(v: string): void; label: string; autoFocus?: boolean }) {
  return (
    <Field label={label}>
      {(fid) => (
        <input
          id={fid}
          className="field num text-center text-[26px] tracking-[0.5em] font-semibold"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
        />
      )}
    </Field>
  )
}

function UnlockDialog({ onDone }: { onDone(ok: boolean): void }) {
  const unlock = useStore((s) => s.unlock)
  const resetPin = useStore((s) => s.resetPin)
  const [pin, setPin] = useState('')
  const [forgot, setForgot] = useState(false)
  const [word, setWord] = useState('')
  const { saving, error, run } = useSubmit()

  const submit = () =>
    run(async () => {
      if (!(await unlock(pin))) {
        setPin('')
        throw new Error('Неправильний PIN.')
      }
      onDone(true)
    })

  if (forgot) {
    return (
      <Modal title="Забули PIN?" onClose={() => onDone(false)} footer={
        <>
          <Button variant="ghost" onClick={() => setForgot(false)}>Назад</Button>
          <Button variant="danger" disabled={word.trim().toUpperCase() !== 'СКИНУТИ'} onClick={() => void resetPin().then(() => onDone(true))}>Вимкнути PIN</Button>
        </>
      }>
        <div className="grid gap-4">
          <p className="text-[14.5px] text-muted">PIN захищає від випадкових змін, а не від злому. Щоб вимкнути його, напишіть слово <b className="text-ink">СКИНУТИ</b>. Дані щоденника залишаться.</p>
          <Field label="Слово для підтвердження">
            {(fid) => <input id={fid} className="field" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />}
          </Field>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title="Введіть PIN" onClose={() => onDone(false)} footer={
      <>
        <Button variant="ghost" onClick={() => onDone(false)}>Скасувати</Button>
        <Button variant="primary" disabled={saving || pin.length < 4} onClick={submit}>Розблокувати</Button>
      </>
    }>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <p className="text-[14px] text-muted">Щоденник захищено від випадкових змін. Після розблокування можна вносити зміни 5 хвилин.</p>
        <PinInput label="PIN" value={pin} onChange={setPin} autoFocus />
        <button type="button" className="justify-self-start text-[13px] font-semibold text-rose" onClick={() => setForgot(true)}>Забули PIN?</button>
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}

/** Hosts the PIN prompt that the store asks for before any change while locked. */
export function LockHost() {
  const [pending, setPending] = useState<((ok: boolean) => void) | null>(null)
  useEffect(() => {
    setUnlockPrompt(() => new Promise<boolean>((resolve) => setPending(() => resolve)))
    return () => setUnlockPrompt(null)
  }, [])
  if (!pending) return null
  return <UnlockDialog onDone={(ok) => { pending(ok); setPending(null) }} />
}

/** Header button: shows whether changes are locked and lets you lock / unlock. */
export function LockBadge() {
  const { enabled, locked } = useLocked()
  const toast = useUi((s) => s.toast)
  const [asking, setAsking] = useState(false)
  if (!enabled) return null
  return (
    <>
      <IconButton
        label={locked ? 'Зміни заблоковано. Натисніть, щоб розблокувати' : 'Заблокувати зміни зараз'}
        className={locked ? 'text-rose' : 'text-pos'}
        onClick={() => {
          if (locked) setAsking(true)
          else { useStore.setState({ unlockedUntil: 0 }); toast('Зміни заблоковано', 'info') }
        }}
      >
        {locked ? <Lock size={19} /> : <LockOpen size={19} />}
      </IconButton>
      {asking && <UnlockDialog onDone={(ok) => { setAsking(false); if (ok) toast('Розблоковано на 5 хвилин', 'info') }} />}
    </>
  )
}

function SetPinDialog({ onClose }: { onClose(): void }) {
  const setPin = useStore((s) => s.setPin)
  const toast = useUi((s) => s.toast)
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const { saving, error, run } = useSubmit()
  const submit = () =>
    run(async () => {
      if (!/^\d{4,6}$/.test(a)) throw new Error('PIN має містити 4–6 цифр.')
      if (a !== b) throw new Error('PIN-коди не збігаються.')
      await setPin(a)
      toast('PIN встановлено', 'info')
      onClose()
    })
  return (
    <Modal title="PIN для змін" onClose={onClose} footer={
      <>
        <Button variant="ghost" onClick={onClose}>Скасувати</Button>
        <Button variant="primary" disabled={saving} onClick={submit}>Зберегти PIN</Button>
      </>
    }>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <PinInput label="Новий PIN (4–6 цифр)" value={a} onChange={setA} autoFocus />
        <PinInput label="Повторіть PIN" value={b} onChange={setB} />
        <button type="submit" hidden />
      </form>
      <FormError error={error} />
    </Modal>
  )
}

/** Settings block: PIN lock + large-amount warning. */
export function ProtectionSettings() {
  const settings = useStore((s) => s.data.settings)
  const update = useStore((s) => s.updateSettings)
  const ensureUnlocked = useStore((s) => s.ensureUnlocked)
  const resetPin = useStore((s) => s.resetPin)
  const { enabled } = useLocked()
  const { toast, confirm } = useUi()
  const [setting, setSetting] = useState(false)
  const [big, setBig] = useState(settings.bigAmount)
  const bigErr = big.trim() === '' ? null : validateAmount(big)

  const turnOff = async () => {
    if (!(await confirm({ title: 'Вимкнути PIN?', message: 'Зміни більше не вимагатимуть PIN-коду.', confirmLabel: 'Вимкнути' }))) return
    try {
      await ensureUnlocked()
      await resetPin()
      toast('PIN вимкнено', 'info')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Не вдалося', 'error')
    }
  }

  return (
    <div className="grid gap-5">
      <ul className="grid gap-2 text-[13.5px] text-muted">
        {[
          'Кнопки зарплати треба утримати, щоб випадковий дотик нічого не записав.',
          'Друга зарплата того ж типу за місяць потребує підтвердження.',
          'Після кожної зміни кілька секунд можна натиснути «Скасувати».',
          'Видалення завжди потребує підтвердження.',
        ].map((t) => (
          <li key={t} className="flex gap-2"><ShieldCheck size={16} className="text-pos flex-none mt-0.5" />{t}</li>
        ))}
      </ul>

      <div className="grid gap-2">
        <span className="font-semibold text-[15px]">PIN для змін</span>
        <p className="text-[13.5px] text-muted">
          {enabled
            ? 'Увімкнено. Переглядати можна вільно, а щоб щось додати, змінити чи видалити, треба ввести PIN. Після цього зміни відкриті 5 хвилин, а замок угорі блокує їх одразу.'
            : 'Вимкнено. Увімкніть, якщо телефон іноді беруть інші люди або щоб нічого не змінилося випадково.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {enabled ? (
            <>
              <Button size="sm" variant="soft" onClick={async () => { try { await ensureUnlocked(); setSetting(true) } catch (e) { toast(e instanceof Error ? e.message : 'Не вдалося', 'error') } }}>Змінити PIN</Button>
              <Button size="sm" variant="danger" onClick={() => void turnOff()}>Вимкнути PIN</Button>
            </>
          ) : (
            <Button size="sm" variant="primary" icon={<Lock size={14} />} onClick={() => setSetting(true)}>Увімкнути PIN</Button>
          )}
        </div>
      </div>

      <div className="grid gap-2">
        <Field label="Питати підтвердження, якщо за раз додається більше ніж (PLN)" error={bigErr} hint="Захищає від зайвого нуля. Інші валюти перераховуються в PLN. Порожнє поле вимикає перевірку.">
          {(fid) => <input id={fid} className="field num" inputMode="decimal" value={big} placeholder="10 000" onChange={(e) => setBig(e.target.value)} />}
        </Field>
        <Button size="sm" variant="soft" className="justify-self-start" disabled={!!bigErr || big === settings.bigAmount} onClick={() =>
          void update({ bigAmount: big.trim() === '' ? '' : toMoney(parseAmount(big)!) }).then(() => toast('Збережено'), (e) => toast(e instanceof Error ? e.message : 'Не вдалося', 'error'))
        }>Зберегти поріг</Button>
      </div>

      {setting && <SetPinDialog onClose={() => setSetting(false)} />}
    </div>
  )
}

/** Asks for confirmation before adding an unusually large amount. Returns false when the user backs out. */
export function useBigAmountCheck() {
  const settings = useStore((s) => s.data.settings)
  const confirm = useUi((s) => s.confirm)
  const f = useFmt()
  return async (amount: Decimal, currency: Currency): Promise<boolean> => {
    if (!settings.bigAmount || !amount.isPositive()) return true
    const pln = convert(amount, currency, 'PLN', settingsPlnRates(settings))
    if (pln.lessThanOrEqualTo(D(settings.bigAmount))) return true
    return confirm({
      title: 'Така велика сума?',
      message: `Ви додаєте ${f.money(amount, currency)}${currency === 'PLN' ? '' : ` (≈ ${f.money(pln, 'PLN')})`}. Це більше за ваш поріг ${f.money(settings.bigAmount, 'PLN')}. Перевірте, чи немає зайвого нуля.`,
      confirmLabel: 'Так, сума правильна',
    })
  }
}
