import { useMemo } from 'react'
import { ScanLine, ArrowDownLeft, ArrowUpRight, HandCoins, PiggyBank, Repeat, ChevronRight, RefreshCw } from 'lucide-react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Bow, Button, Card, Decor, EmptyState, Progress, SectionTitle, cx, useFmt } from '../../components/ui'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { navigate } from '../../state/route'
import { computeBalances } from '../../domain/ledger'
import { debtOverview, displayRates, monthlySeries, periodSummary, pnlItems, totalIn } from '../../domain/reports'
import { buildHistory } from '../../domain/history'
import { plannedOverview } from '../../domain/planned'
import { convert, D, formatNumber } from '../../lib/money'
import { fromISO, lastMonths, presetRange } from '../../lib/dates'
import { CURRENCIES } from '../../domain/types'
import { TxRow } from '../history/TxRow'


export function Dashboard() {
  const data = useStore((s) => s.data)
  const open = useUi((s) => s.open)
  const live = useStore((st) => st.live)
  const refreshRates = useStore((st) => st.refreshRates)
  const f = useFmt()
  const s = data.settings

  const balances = useMemo(() => computeBalances(data), [data])
  const { rates, fallback } = useMemo(() => displayRates(data), [data])
  const total = totalIn(balances, rates, s.dashboardCurrency)
  const items = useMemo(() => pnlItems(data), [data])
  const month = periodSummary(items, presetRange('month'), data.categories)
  const debts = debtOverview(data, rates)
  const iOweHere = convert(debts.iOwePln, 'PLN', s.dashboardCurrency, rates)
  const planned = plannedOverview(data, rates)
  const plannedHere = convert(planned.unpaidPln, 'PLN', s.dashboardCurrency, rates)
  const recent = useMemo(() => buildHistory(data).slice(0, 6), [data])
  const series = monthlySeries(items, lastMonths(6)).map((m) => ({
    name: fromISO(`${m.month}-01`).toLocaleDateString('uk-UA', { month: 'short' }),
    Доходи: m.income.toNumber(),
    Витрати: m.expense.toNumber(),
  }))
  const budget = s.monthlyBudget ? D(s.monthlyBudget) : null
  const remaining = budget ? budget.minus(month.expense) : null
  const isEmpty = !data.transactions.length && !data.debts.length

  const hour = new Date().getHours()
  const greet = hour < 5 ? 'Доброї ночі' : hour < 12 ? 'Доброго ранку' : hour < 18 ? 'Доброго дня' : 'Доброго вечора'

  const quick = [
    { label: 'Сканувати чек', icon: ScanLine, run: () => open({ kind: 'scanExpense' }) },
    { label: 'Витрата', icon: ArrowUpRight, run: () => open({ kind: 'incomeExpense', mode: 'expense' }) },
    { label: 'Дохід', icon: ArrowDownLeft, run: () => open({ kind: 'incomeExpense', mode: 'income' }) },
    { label: 'Обмін', icon: Repeat, run: () => open({ kind: 'exchange' }) },
    { label: 'Погасити борг', icon: HandCoins, run: () => (data.debts.length ? open({ kind: 'repay' }) : open({ kind: 'debt' })) },
    { label: 'Додати кошти', icon: PiggyBank, run: () => open({ kind: 'walletMove', mode: 'deposit', currency: 'PLN' }) },
  ]

  return (
    <div className="grid gap-5">
      <header className="anim-rise">
        <p className="text-muted text-[14px]">{new Date().toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="font-display text-[34px] leading-[1.05] font-semibold">{greet}</h1>
      </header>

      {/* Cover page: the one big number */}
      <Card className="paper relative overflow-hidden p-6 sm:p-8 anim-rise">
        <Decor>
          <Bow className="absolute right-5 top-4 w-16 h-11 opacity-90" />
          <div className="pearls absolute left-0 right-0 bottom-0" />
        </Decor>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <p className="text-[13px] font-semibold text-muted">Загальний баланс у {s.dashboardCurrency}</p>
        </div>
        <p className="num font-sans font-semibold tracking-[-0.02em] text-[clamp(34px,8vw,52px)] leading-[1.05]" data-testid="total-balance">
          {f.money(total, s.dashboardCurrency)}
        </p>
        {(debts.iOwePln.greaterThan(0) || planned.unpaid.length > 0) && (
          <div className="mt-2 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            {debts.iOwePln.greaterThan(0) && (
              <p className="num font-semibold text-[17px] text-[#c0476a] dark:text-[#ff9fb8]" data-testid="after-debts" title="Сума моїх непогашених боргів">{f.money(iOweHere.negated(), s.dashboardCurrency, { sign: true })}</p>
            )}
            {planned.unpaid.length > 0 && (
              <button type="button" onClick={() => navigate('planned')} className="ml-auto text-right text-[11px] leading-[1.35] text-muted hover:text-rose" data-testid="planned-left-dash" title="Заплановані витрати">
                <span className="block">Заплановані: <span className="num font-semibold text-[#c0476a] dark:text-[#ff9fb8]">{f.money(plannedHere.negated(), s.dashboardCurrency, { sign: true })}</span></span>
                <span className="block">Лишиться: <span className="num font-semibold text-ink">{f.money(total.minus(plannedHere), s.dashboardCurrency)}</span></span>
              </button>
            )}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted">
          <span className="num">USD {formatNumber(rates.USD, f.locale)} · EUR {formatNumber(rates.EUR, f.locale)}</span>
          {s.displayRateSource === 'manual' && s.autoRates && (
            <button type="button" onClick={() => void refreshRates()} disabled={live.status === 'loading'} className="inline-flex items-center gap-1.5 text-faint hover:text-rose min-h-9" title="Оновити курси НБП">
              <RefreshCw size={13} className={live.status === 'loading' ? 'animate-spin' : ''} />
              {live.status === 'error' ? <span className="text-[#c0476a]">НБП недоступний</span> : s.ratesDate ? `НБП, ${f.date(s.ratesDate, { day: 'numeric', month: 'long' })}` : 'НБП'}
            </button>
          )}
          {fallback.length > 0 && s.displayRateSource !== 'manual' && <span className="text-faint">({fallback.join(', ')}: обмінів ще немає, використано ручний курс)</span>}
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3 mt-6 mb-2">
          {CURRENCIES.map((c) => (
            <button key={c} type="button" onClick={() => navigate('wallets')} className="text-left rounded-2xl bg-surface/80 border border-line px-2.5 sm:px-3 py-3 hover:border-rose transition-colors">
              <span className="block text-[12px] font-bold text-rose tracking-wide">{c}</span>
              <span className={cx('block num font-semibold text-[clamp(12.5px,3.5vw,17px)]', balances[c].isNegative() && 'text-[#c0476a]')} data-testid={`balance-${c}`}>{f.money(balances[c], c)}</span>
              {c !== s.dashboardCurrency && <span className="block num text-[11.5px] text-faint">≈ {f.money(convert(balances[c], c, s.dashboardCurrency, rates), s.dashboardCurrency)}</span>}
            </button>
          ))}
        </div>
      </Card>

      <div className="scroll-x -mx-4 px-4 sm:mx-0 sm:px-0">
        <div className="flex gap-2 w-max sm:w-auto sm:flex-wrap">
          {quick.map((q) => (
            <Button key={q.label} variant="outline" icon={<q.icon size={16} className="text-rose" />} onClick={q.run}>{q.label}</Button>
          ))}
        </div>
      </div>

      {isEmpty && (
        <Card className="anim-rise">
          <EmptyState
            title="Ваш щоденник готовий"
            text="Почніть із коштів, які є у кожному гаманці. Усе інше будується від цього."
            action={<Button variant="primary" onClick={() => open({ kind: 'walletMove', mode: 'deposit', currency: 'PLN' })}>Додати перший баланс</Button>}
          />
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Дохід цього місяця" value={f.money(month.income, 'PLN')} tone="pos" testId="month-income" />
        <Stat label="Витрати цього місяця" value={f.money(month.expense, 'PLN')} testId="month-expense" />
        <Card className="p-4 sm:p-5">
          <p className="text-[12.5px] font-semibold text-muted">Залишок бюджету</p>
          {budget && remaining ? (
            <>
              <p className={cx('num font-semibold text-[19px] mt-1', remaining.isNegative() && 'text-[#c0476a]')} data-testid="budget-left">{f.money(remaining, 'PLN')}</p>
              <Progress className="mt-2.5" value={budget.isZero() ? 1 : month.expense.dividedBy(budget).toNumber()} />
              <p className="text-[12px] text-faint mt-1.5 num">з {f.money(budget, 'PLN')}</p>
            </>
          ) : (
            <button type="button" className="mt-2 text-[14px] font-semibold text-rose text-left" onClick={() => navigate('preferences')}>Встановити місячний бюджет</button>
          )}
        </Card>
        <Card className="p-4 sm:p-5">
          <button type="button" className="text-left w-full" onClick={() => navigate('debts')}>
            <p className="text-[12.5px] font-semibold text-muted">Непогашені борги</p>
            <p className="num font-semibold text-[19px] mt-1" data-testid="debts-i-owe">{f.money(debts.iOwePln, 'PLN')}</p>
            <p className="text-[12px] text-faint">Мої борги · відкритих: {debts.iOweCount}</p>
            <p className="num text-[13.5px] font-semibold text-pos mt-1">{f.money(debts.owedToMePln, 'PLN')}</p>
            <p className="text-[12px] text-faint">Мені винні · відкритих: {debts.owedToMeCount}</p>
          </button>
        </Card>
      </div>

      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-5">
        <Card className="p-5 sm:p-6">
          <SectionTitle action={<Button size="sm" variant="ghost" onClick={() => navigate('history')}>Уся історія <ChevronRight size={14} /></Button>}>Останні записи</SectionTitle>
          {recent.length ? <ul>{recent.map((h) => <TxRow key={h.key} item={h} compact />)}</ul> : <p className="text-muted text-[14px] py-4">Ще нічого не записано.</p>}
        </Card>
        <Card className="p-5 sm:p-6">
          <SectionTitle>Шість місяців</SectionTitle>
          <p className="text-[13px] text-muted -mt-2 mb-3">Доходи та витрати в PLN</p>
          <div className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} barGap={3} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
                <Tooltip
                  cursor={{ fill: 'var(--blush-soft)' }}
                  contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 14, fontSize: 13 }}
                  formatter={(v) => f.money(String(v), 'PLN')}
                />
                <Bar dataKey="Доходи" fill="var(--blush)" radius={[6, 6, 2, 2]} maxBarSize={18} />
                <Bar dataKey="Витрати" fill="var(--rose)" radius={[6, 6, 2, 2]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex gap-4 text-[12.5px] text-muted mt-2">
            <span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-blush" />Доходи</span>
            <span className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full bg-rose" />Витрати</span>
          </div>
        </Card>
      </div>
    </div>
  )
}

function Stat({ label, value, tone, testId }: { label: string; value: string; tone?: 'pos'; testId?: string }) {
  return (
    <Card className="p-4 sm:p-5">
      <p className="text-[12.5px] font-semibold text-muted">{label}</p>
      <p className={cx('num font-semibold text-[19px] mt-1', tone === 'pos' && 'text-pos')} data-testid={testId}>{value}</p>
    </Card>
  )
}
