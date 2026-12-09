import { useMemo, useState } from 'react'
import { Check, Plus, Repeat, CalendarDays } from 'lucide-react'
import { Button, Card, EmptyState, PageHeader, cx, useFmt } from '../../components/ui'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import { computeBalances } from '../../domain/ledger'
import { displayRates, totalIn } from '../../domain/reports'
import { plannedOverview, type PlannedState } from '../../domain/planned'
import { convert } from '../../lib/money'

export function PlannedPage() {
  const data = useStore((s) => s.data)
  const pay = useStore((s) => s.payPlanned)
  const { open, toast } = useUi()
  const f = useFmt()
  const [busy, setBusy] = useState<string | null>(null)
  const cur = data.settings.dashboardCurrency
  const { rates } = useMemo(() => displayRates(data), [data])
  const ov = useMemo(() => plannedOverview(data, rates), [data, rates])
  const total = totalIn(computeBalances(data), rates, cur)
  const unpaidHere = convert(ov.unpaidPln, 'PLN', cur, rates)
  const left = total.minus(unpaidHere)

  const order = (s: PlannedState) => (s.paid ? 1 : 0)
  const list = [...ov.states].sort((a, b) => order(a) - order(b) || (a.due || '9999').localeCompare(b.due || '9999') || a.plan.createdAt - b.plan.createdAt)

  const onPay = async (s: PlannedState) => {
    setBusy(s.plan.id)
    try {
      await pay(s.plan.id)
      toast(`Сплачено: ${s.plan.title}`)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const when = (s: PlannedState) =>
    s.plan.repeat === 'monthly'
      ? `Щомісяця, ${s.plan.day}-го`
      : s.due ? `Одноразово, до ${f.date(s.due, { day: 'numeric', month: 'short' })}` : 'Одноразово'

  return (
    <div>
      <PageHeader
        title="Заплановані витрати"
        subtitle="Обов’язкові щомісячні та одноразові платежі. Одне натискання — і гроші списано з гаманця."
        actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => open({ kind: 'planned' })}>Додати</Button>}
      />

      <div className="grid grid-cols-2 gap-3 mb-5">
        <Card className="p-5">
          <p className="text-[12.5px] font-semibold text-muted">Ще сплатити</p>
          <p className="num font-semibold text-[22px] text-rose" data-testid="planned-unpaid">{f.money(unpaidHere, cur)}</p>
          <p className="text-[12px] text-faint">несплачених: {ov.unpaid.length} · у {cur}</p>
        </Card>
        <Card className="p-5">
          <p className="text-[12.5px] font-semibold text-muted">Після оплати лишиться</p>
          <p className={cx('num font-semibold text-[22px]', left.isNegative() ? 'text-[#c0476a]' : 'text-pos')} data-testid="planned-left">{f.money(left, cur)}</p>
          <p className="text-[12px] text-faint">із балансу {f.money(total, cur)}</p>
        </Card>
      </div>

      <Card className="p-4 sm:p-6">
        {list.length ? (
          <ul className="grid gap-2.5">
            {list.map((s) => (
              <li key={s.plan.id} className={cx('flex items-center gap-2 rounded-2xl border p-2 pl-4 transition-colors', s.paid ? 'border-line bg-surface-2/60' : s.overdue ? 'border-[#e7a3b5]' : 'border-line')}>
                <button type="button" onClick={() => open({ kind: 'planned', plan: s.plan })} className="flex-1 min-w-0 text-left py-1.5" aria-label={`Редагувати: ${s.plan.title}`}>
                  <p className={cx('font-semibold text-[15px] truncate', s.paid && 'text-muted line-through decoration-1')}>{s.plan.title}</p>
                  <p className="text-[12.5px] text-muted flex items-center gap-1 min-w-0">
                    {s.plan.repeat === 'monthly' ? <Repeat size={12} className="flex-none" /> : <CalendarDays size={12} className="flex-none" />}
                    <span className="truncate">{when(s)}</span>
                  </p>
                  <p className="num font-semibold text-[15px] mt-0.5">{f.money(s.plan.amount, s.plan.currency)}</p>
                  {s.overdue && <p className="text-[11.5px] font-semibold text-[#c0476a]">Прострочено</p>}
                </button>
                {s.paid ? (
                  <span className="flex-none inline-flex items-center gap-1 min-h-11 px-3 rounded-xl text-[13px] font-semibold text-pos bg-[#e3f3ea] dark:bg-[#1f3a2c]" title={`Сплачено ${f.date(s.paid.date, { day: 'numeric', month: 'short' })}`}>
                    <Check size={15} /> Сплачено
                  </span>
                ) : (
                  <Button variant="primary" size="sm" className="flex-none min-h-11" icon={<Check size={15} />} disabled={busy === s.plan.id} onClick={() => void onPay(s)} data-testid="pay-planned">
                    Сплатити
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="Запланованих витрат ще немає"
            text="Додайте оренду, підписки чи разову покупку, і бачитимете, скільки лишиться після всіх оплат."
            action={<Button variant="primary" onClick={() => open({ kind: 'planned' })}>Додати витрату</Button>}
          />
        )}
      </Card>
    </div>
  )
}
