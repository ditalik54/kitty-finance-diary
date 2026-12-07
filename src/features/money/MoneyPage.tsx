import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Tags, ScanLine } from 'lucide-react'
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts'
import { Button, Card, EmptyState, PageHeader, Segmented, cx, useFmt } from '../../components/ui'
import { PeriodFilter } from '../../components/PeriodFilter'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { periodSummary, pnlItems } from '../../domain/reports'
import { buildHistory } from '../../domain/history'
import { inRange, presetRange, today, type DateRange, type PeriodPreset } from '../../lib/dates'
import { TxRow } from '../history/TxRow'

export function MoneyPage() {
  const data = useStore((s) => s.data)
  const open = useUi((s) => s.open)
  const f = useFmt()
  const [preset, setPreset] = useState<PeriodPreset>('month')
  const [custom, setCustom] = useState<DateRange>({ from: today().slice(0, 8) + '01', to: today() })
  const [type, setType] = useState<'all' | 'income' | 'expense'>('all')
  const range = presetRange(preset, new Date(), custom)
  const items = useMemo(() => pnlItems(data), [data])
  const sum = periodSummary(items, range, data.categories)
  const pnlIds = new Set(items.filter((i) => type === 'all' || i.type === type).map((i) => i.id))
  const rows = useMemo(
    () => buildHistory(data).filter((h) => inRange(h.date, range) && pnlIds.has(h.ref.type === 'tx' ? h.ref.tx.id : h.ref.debt.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, range.from, range.to, type],
  )

  return (
    <div>
      <PageHeader
        title="Витрати та доходи"
        subtitle="Звіти в PLN, вашій основній валюті обліку."
        actions={
          <>
            <Button variant="soft" icon={<ScanLine size={16} />} onClick={() => open({ kind: 'scanExpense' })}>Сканувати витрату</Button>
            <Button variant="primary" icon={<ArrowUpRight size={16} />} onClick={() => open({ kind: 'incomeExpense', mode: 'expense' })}>Витрата</Button>
            <Button variant="soft" icon={<ArrowDownLeft size={16} />} onClick={() => open({ kind: 'incomeExpense', mode: 'income' })}>Дохід</Button>
            <Button variant="ghost" icon={<Tags size={16} />} onClick={() => open({ kind: 'categories' })}>Категорії</Button>
          </>
        }
      />
      <div className="mb-4">
        <PeriodFilter preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} />
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-5">
        {[
          { label: 'Доходи', v: sum.income, cls: 'text-pos', id: 'p-income' },
          { label: 'Витрати', v: sum.expense, cls: '', id: 'p-expense' },
          { label: 'Різниця', v: sum.net, cls: sum.net.isNegative() ? 'text-[#c0476a]' : 'text-ink', id: 'p-net', sign: true },
        ].map((x) => (
          <Card key={x.label} className="p-3.5 sm:p-5">
            <p className="text-[12.5px] font-semibold text-muted">{x.label}</p>
            <p className={cx('num font-semibold text-[15px] sm:text-[20px] mt-0.5', x.cls)} data-testid={x.id}>{f.money(x.v, 'PLN', { sign: x.sign })}</p>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-[1fr_1.35fr] gap-5 items-start">
        <Card className="p-5 sm:p-6">
          <h2 className="font-display text-[22px] font-semibold mb-3">Куди пішли гроші</h2>
          {sum.byCategory.length ? (
            <>
              <div className="relative h-[180px] mb-3">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={sum.byCategory.map((c) => ({ name: c.category?.name ?? 'Інше', value: c.total.toNumber(), color: c.category?.color ?? '#ccc' }))} dataKey="value" innerRadius="68%" outerRadius="96%" paddingAngle={2} stroke="none" isAnimationActive={false}>
                      {sum.byCategory.map((c) => <Cell key={c.categoryId} fill={c.category?.color ?? '#ccc'} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 grid place-items-center pointer-events-none text-center">
                  <div>
                    <p className="text-[12px] text-muted">Витрачено</p>
                    <p className="num font-semibold text-[17px]">{f.money(sum.expense, 'PLN', { decimals: 0 })}</p>
                  </div>
                </div>
              </div>
              <ul className="grid gap-2.5">
                {sum.byCategory.map((c) => (
                  <li key={c.categoryId} className="grid gap-1">
                    <div className="flex items-center gap-2 text-[14px]">
                      <span className="w-2.5 h-2.5 rounded-full flex-none" style={{ background: c.category?.color }} />
                      <span className="flex-1 truncate">{c.category?.name ?? 'Без категорії'}</span>
                      <span className="text-faint num text-[12.5px]">{Math.round(c.share * 100)}%</span>
                      <span className="num font-semibold">{f.money(c.total, 'PLN')}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-blush-soft"><div className="h-full rounded-full" style={{ width: `${c.share * 100}%`, background: c.category?.color }} /></div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-muted text-[14px] py-6">У цьому періоді витрат немає.</p>
          )}
        </Card>
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h2 className="font-display text-[22px] font-semibold">Записи</h2>
            <Segmented ariaLabel="Показати" value={type} onChange={setType} options={[{ value: 'all', label: 'Усі' }, { value: 'expense', label: 'Витрати' }, { value: 'income', label: 'Доходи' }]} />
          </div>
          {rows.length ? (
            <ul>{rows.map((h) => <TxRow key={h.key} item={h} />)}</ul>
          ) : (
            <EmptyState title="Тут поки порожньо" text="Тут з’являться доходи та витрати, записані за цей період." action={<Button variant="primary" onClick={() => open({ kind: 'incomeExpense', mode: 'expense' })}>Додати витрату</Button>} />
          )}
        </Card>
      </div>
    </div>
  )
}
