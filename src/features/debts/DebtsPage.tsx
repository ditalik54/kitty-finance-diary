import { useMemo, useState } from 'react'
import { HandCoins, Plus } from 'lucide-react'
import { Button, Card, EmptyState, PageHeader, Progress, Segmented, cx, useFmt } from '../../components/ui'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { debtOverview, displayRates } from '../../domain/reports'
import { STATUS_LABEL, STATUS_STYLE } from './DebtProfile'
import type { Currency } from '../../domain/types'

type Tab = 'i_owe' | 'owed_to_me' | 'paid'

export function DebtsPage() {
  const data = useStore((s) => s.data)
  const open = useUi((s) => s.open)
  const f = useFmt()
  const [tab, setTab] = useState<Tab>('i_owe')
  const { rates } = useMemo(() => displayRates(data), [data])
  const ov = useMemo(() => debtOverview(data, rates), [data, rates])
  const list = ov.states
    .filter((s) => (tab === 'paid' ? s.status === 'paid' : s.status !== 'paid' && s.debt.direction === tab))
    .sort((a, b) => (a.debt.dueDate || '9999') .localeCompare(b.debt.dueDate || '9999') || b.debt.createdAt - a.debt.createdAt)
  const amounts = (m: Partial<Record<Currency, { toString(): string }>>) =>
    (Object.entries(m) as [Currency, { toString(): string }][]).map(([c, v]) => f.money(v.toString(), c)).join(' + ') || '—'

  return (
    <div>
      <PageHeader
        title="Борги"
        subtitle="Кожен борг має власну валюту, профіль та історію платежів."
        actions={
          <>
            <Button variant="primary" icon={<HandCoins size={16} />} onClick={() => open({ kind: 'repay' })} disabled={!ov.states.some((s) => s.status !== 'paid')}>Погасити борг</Button>
            <Button variant="soft" icon={<Plus size={16} />} onClick={() => open({ kind: 'debt', direction: tab === 'owed_to_me' ? 'owed_to_me' : 'i_owe' })}>Новий борг</Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 mb-5">
        <Card className="p-5">
          <p className="text-[12.5px] font-semibold text-muted">Мої борги загалом</p>
          <p className="num font-semibold text-[22px] text-rose" data-testid="total-i-owe">{f.money(ov.iOwePln, 'PLN')}</p>
          <p className="text-[12px] text-faint">відкритих: {ov.iOweCount} · у перерахунку на PLN</p>
        </Card>
        <Card className="p-5">
          <p className="text-[12.5px] font-semibold text-muted">Мені винні загалом</p>
          <p className="num font-semibold text-[22px] text-pos" data-testid="total-owed-to-me">{f.money(ov.owedToMePln, 'PLN')}</p>
          <p className="text-[12px] text-faint">відкритих: {ov.owedToMeCount} · у перерахунку на PLN</p>
        </Card>
      </div>

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5 items-start">
        <Card className="p-5 sm:p-6">
          <Segmented className="mb-4" ariaLabel="Список боргів" value={tab} onChange={setTab} options={[{ value: 'i_owe', label: 'Мої борги' }, { value: 'owed_to_me', label: 'Мені винні' }, { value: 'paid', label: 'Погашені' }]} />
          {list.length ? (
            <ul className="grid gap-2.5">
              {list.map((s) => (
                <li key={s.debt.id}>
                  <button type="button" onClick={() => open({ kind: 'debtProfile', debtId: s.debt.id })} className="w-full text-left rounded-2xl border border-line hover:border-rose transition-colors p-4 grid gap-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-[15.5px] truncate">{s.debt.person}</p>
                        <p className="text-[12.5px] text-muted truncate">
                          {s.debt.description || (s.debt.direction === 'i_owe' ? 'Мій борг' : 'Мені винні')}
                          {s.debt.dueDate ? ` · до ${f.date(s.debt.dueDate, { day: 'numeric', month: 'short' })}` : ''}
                        </p>
                      </div>
                      <div className="text-right flex-none">
                        <p className="num font-semibold">{f.money(s.remaining, s.debt.currency)}</p>
                        <p className="num text-[12px] text-faint">з {f.money(s.debt.amount, s.debt.currency)}</p>
                      </div>
                    </div>
                    <Progress value={s.progress} />
                    <div className="flex justify-between text-[12px]">
                      <span className={cx('px-2 py-0.5 rounded-full font-semibold capitalize', STATUS_STYLE[s.status])}>{STATUS_LABEL[s.status]}</span>
                      <span className="text-muted">{Math.round(s.progress * 100)}% погашено</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              title={tab === 'paid' ? 'Погашених боргів ще немає' : 'Відкритих боргів немає'}
              text={tab === 'paid' ? 'Борги переходять сюди, коли залишок стає нульовим.' : 'Додайте борг, щоб бачити, хто кому скільки винен, із прогресом та історією платежів.'}
              action={tab !== 'paid' ? <Button variant="primary" onClick={() => open({ kind: 'debt', direction: tab })}>Додати борг</Button> : undefined}
            />
          )}
        </Card>
        <Card className="p-5 sm:p-6">
          <h2 className="font-display text-[22px] font-semibold mb-3">За людьми</h2>
          {ov.people.length ? (
            <ul className="grid gap-3">
              {ov.people.map((p) => (
                <li key={p.person} className="flex justify-between gap-3 text-[14px] border-b border-line last:border-0 pb-3 last:pb-0">
                  <span className="font-semibold truncate">{p.person}</span>
                  <span className="text-right">
                    {Object.keys(p.iOwe).length > 0 && <span className="block num text-rose">Мій борг {amounts(p.iOwe)}</span>}
                    {Object.keys(p.owedToMe).length > 0 && <span className="block num text-pos">Винні мені {amounts(p.owedToMe)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[14px] text-muted">Тут з’являться відкриті залишки за кожною людиною.</p>
          )}
        </Card>
      </div>
    </div>
  )
}
