import { useMemo, useRef, useState } from 'react'
import { Banknote, ChevronLeft, ChevronRight, CreditCard, Pencil, Trash2, Check } from 'lucide-react'
import { Card, EmptyState, IconButton, PageHeader, Segmented, cx, useFmt } from '../../components/ui'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, sum } from '../../lib/money'
import { formatDate, stampTime } from '../../lib/dates'
import { SALARY_LABELS, isSalary } from '../../domain/salary'
import { SALARY_CURRENCY, type SalaryType } from '../../domain/types'

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Щось пішло не так')

function SalaryButton({ type }: { type: SalaryType }) {
  const settings = useStore((s) => s.data.settings)
  const record = useStore((s) => s.recordSalary)
  const { open, toast } = useUi()
  const f = useFmt()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const lock = useRef(false)
  const amount = type === 'bank' ? settings.salaryBank : settings.salaryCash
  const currency = SALARY_CURRENCY[type]
  const Icon = type === 'bank' ? CreditCard : Banknote
  const configured = !!amount && D(amount).isPositive()

  const press = async () => {
    if (lock.current) return
    if (!configured) return open({ kind: 'salaryAmount', type })
    lock.current = true
    setBusy(true)
    try {
      const tx = await record(type)
      setDone(true)
      toast(`Зарплату записано: ${f.money(tx.amount, currency)} · ${formatDate(tx.date, 'uk-UA', { day: 'numeric', month: 'long' })}, ${stampTime(tx.salary!.at)}`)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      // A short cool-down so a double tap can never record the salary twice.
      setTimeout(() => { lock.current = false; setBusy(false); setDone(false) }, 1600)
    }
  }

  return (
    <div className="grid gap-2.5">
      <button type="button" onClick={() => void press()} disabled={busy} aria-busy={busy} className="salary-btn w-full rounded-[28px] px-5 py-5 sm:py-6 text-left flex items-center gap-4 min-h-[112px]">
        <span className="grid place-items-center w-14 h-14 rounded-2xl bg-white/18 ring-1 ring-white/30 flex-none">
          {done ? <Check size={28} strokeWidth={2.2} /> : <Icon size={28} strokeWidth={1.7} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[19px] font-semibold leading-tight">{SALARY_LABELS[type]}</span>
          <span className="block text-[13.5px] text-white/85 mt-1">
            {busy ? (done ? 'Записано ✓' : 'Записую…') : configured ? `+ ${f.money(amount, currency)} у гаманець ${currency}` : 'Спочатку вкажіть суму'}
          </span>
        </span>
      </button>
      <div className="flex items-center justify-between gap-2 px-2">
        <span className="text-[13.5px] text-muted">
          {type === 'bank' ? 'Щомісячна зарплата' : 'Зарплата готівкою'}:{' '}
          <span className="num font-semibold text-ink">{configured ? `${f.money(amount, currency, { })}` : 'не вказано'}</span>
        </span>
        <button type="button" onClick={() => open({ kind: 'salaryAmount', type })} className="text-[13px] font-semibold text-[#d41b7c] dark:text-[#ff7cbf] px-3 min-h-9 rounded-full hover:bg-blush-soft">
          Змінити суму
        </button>
      </div>
    </div>
  )
}

type Scope = 'month' | 'year' | 'all'
const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень']

function SalaryHistory() {
  const txs = useStore((s) => s.data.transactions)
  const rates = useStore((s) => s.data.settings.rates)
  const del = useStore((s) => s.deleteTransaction)
  const { open, confirm, toast } = useUi()
  const f = useFmt()
  const now = new Date()
  const [scope, setScope] = useState<Scope>('month')
  const [kind, setKind] = useState<'all' | SalaryType>('all')
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() })

  const all = useMemo(() => txs.filter(isSalary).sort((a, b) => (b.salary.at < a.salary.at ? -1 : b.salary.at > a.salary.at ? 1 : b.createdAt - a.createdAt)), [txs])
  const prefix = scope === 'month' ? `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}` : scope === 'year' ? `${cursor.y}` : ''
  const list = all.filter((t) => t.date.startsWith(prefix) && (kind === 'all' || t.salary.type === kind))
  const pln = sum(list.filter((t) => t.currency === 'PLN').map((t) => t.amount))
  const eur = sum(list.filter((t) => t.currency === 'EUR').map((t) => t.amount))
  const totalPln = sum(list.map((t) => D(t.amount).times(t.currency === 'PLN' ? 1 : D(t.rateToPln || rates.EUR))))

  const step = (d: number) =>
    setCursor((c) => {
      if (scope === 'year') return { ...c, y: c.y + d }
      const m = c.m + d
      return { y: c.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 }
    })

  const remove = async (id: string, label: string) => {
    const ok = await confirm({ title: 'Видалити цю зарплату?', message: `${label} буде видалено, а сума списана з гаманця назад. Цю дію не можна скасувати.`, confirmLabel: 'Видалити', danger: true })
    if (!ok) return
    try {
      await del(id)
      toast('Запис видалено')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="font-display text-[24px] font-semibold leading-tight">Історія зарплат</h2>
        <Segmented ariaLabel="Період" value={scope} onChange={setScope} options={[{ value: 'month', label: 'Місяць' }, { value: 'year', label: 'Рік' }, { value: 'all', label: 'Усе' }]} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        {scope !== 'all' ? (
          <div className="flex items-center gap-1">
            <IconButton label={scope === 'month' ? 'Попередній місяць' : 'Попередній рік'} onClick={() => step(-1)}><ChevronLeft size={18} /></IconButton>
            <span className="min-w-[128px] text-center font-semibold text-[15px] capitalize">{scope === 'month' ? `${MONTHS[cursor.m]} ${cursor.y}` : cursor.y}</span>
            <IconButton label={scope === 'month' ? 'Наступний місяць' : 'Наступний рік'} onClick={() => step(1)}><ChevronRight size={18} /></IconButton>
          </div>
        ) : <span className="text-[14px] text-muted">Увесь час</span>}
        <Segmented ariaLabel="Тип зарплати" value={kind} onChange={setKind} options={[{ value: 'all', label: 'Усі' }, { value: 'bank', label: 'Карта' }, { value: 'cash', label: 'Готівка' }]} />
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { label: 'На карту', v: f.money(pln, 'PLN') },
          { label: 'Готівкою', v: f.money(eur, 'EUR') },
          { label: 'Разом у PLN', v: f.money(totalPln, 'PLN') },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl bg-surface-2 px-3 py-2.5 min-w-0">
            <span className="block text-[11.5px] text-muted font-semibold">{s.label}</span>
            <span className="block num font-semibold text-[14px] truncate">{s.v}</span>
          </div>
        ))}
      </div>

      {list.length === 0 ? (
        <EmptyState title="Ще немає записів" text="Натисніть кнопку зарплати, коли отримаєте гроші. Дата й час запишуться самі." />
      ) : (
        <ul>
          {list.map((t) => {
            const Icon = t.salary.type === 'bank' ? CreditCard : Banknote
            const when = `${formatDate(t.date, 'uk-UA', { day: 'numeric', month: 'long', year: 'numeric' })}, ${stampTime(t.salary.at)}`
            return (
              <li key={t.id} className="flex items-center gap-3 py-3 border-b border-line last:border-0">
                <span className={cx('grid place-items-center w-10 h-10 rounded-2xl flex-none text-white', t.salary.type === 'bank' ? 'bg-[#d41b7c]' : 'bg-[#ec3d97]')}>
                  <Icon size={18} strokeWidth={1.8} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-[14.5px] leading-snug">{t.note || SALARY_LABELS[t.salary.type]}</span>
                  <span className="block text-[12.5px] text-muted">{when}</span>
                </span>
                <span className="flex flex-col items-end flex-none">
                  <span className="num font-semibold text-[14.5px] text-pos">{f.money(t.amount, t.currency, { sign: true })}</span>
                  <span className="flex -mr-2 -mb-1.5">
                    <IconButton label="Редагувати" className="!w-8 !h-8" onClick={() => open({ kind: 'salaryEdit', tx: t })}><Pencil size={15} /></IconButton>
                    <IconButton label="Видалити" className="!w-8 !h-8" onClick={() => void remove(t.id, `${SALARY_LABELS[t.salary.type]} від ${when}`)}><Trash2 size={15} /></IconButton>
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

export function SalaryPage() {
  return (
    <div className="grid gap-6">
      <PageHeader title="Моя зарплата 🎀" subtitle="Натисніть кнопку, коли отримаєте зарплату. Дата й час запишуться автоматично." />
      <div className="grid gap-5 sm:grid-cols-2">
        <SalaryButton type="bank" />
        <SalaryButton type="cash" />
      </div>
      <SalaryHistory />
    </div>
  )
}
