import { useMemo, useState } from 'react'
import { Minus, Plus, Scale } from 'lucide-react'
import { Button, Card, Decor, EmptyState, PageHeader, cx, useFmt, Bow } from '../../components/ui'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { computeBalances, walletLedger } from '../../domain/ledger'
import { buildHistory } from '../../domain/history'
import { CURRENCY_META } from '../../lib/money'
import { CURRENCIES, type Currency } from '../../domain/types'
import { TxRow } from '../history/TxRow'

export function WalletsPage() {
  const data = useStore((s) => s.data)
  const open = useUi((s) => s.open)
  const f = useFmt()
  const [cur, setCur] = useState<Currency>('PLN')
  const balances = useMemo(() => computeBalances(data), [data])
  const history = useMemo(() => new Map(buildHistory(data).map((h) => [h.ref.type === 'tx' ? h.ref.tx.id : h.ref.debt.id, h])), [data])
  const ledger = useMemo(() => walletLedger(data, cur).reverse(), [data, cur])

  return (
    <div>
      <PageHeader title="Гаманці" subtitle="Три незалежні гаманці. Кожен баланс — це сума записаних рухів коштів." />
      <div className="grid grid-cols-3 gap-2 sm:gap-3 mb-5">
        {CURRENCIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCur(c)}
            aria-pressed={cur === c}
            className={cx('relative text-left rounded-3xl border p-3 sm:p-5 transition-all overflow-hidden', cur === c ? 'paper border-rose shadow-soft' : 'bg-surface border-line hover:border-blush')}
          >
            {cur === c && <Decor><Bow className="hidden sm:block absolute right-3 top-3 w-9 h-6" /></Decor>}
            <span className="block text-[12.5px] font-bold text-rose tracking-wide">{c}<span className="hidden sm:inline"> · {CURRENCY_META[c].name}</span></span>
            <span className={cx('block num font-semibold text-[clamp(13px,3.8vw,26px)] mt-1', balances[c].isNegative() && 'text-[#c0476a]')} data-testid={`wallet-${c}`}>{f.money(balances[c], c)}</span>
          </button>
        ))}
      </div>
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 className="font-display text-[22px] font-semibold">Історія гаманця {cur}</h2>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" icon={<Plus size={15} />} onClick={() => open({ kind: 'walletMove', mode: 'deposit', currency: cur })}>Додати кошти</Button>
            <Button variant="soft" size="sm" icon={<Minus size={15} />} onClick={() => open({ kind: 'walletMove', mode: 'withdrawal', currency: cur })}>Зняти</Button>
            <Button variant="soft" size="sm" icon={<Scale size={15} />} onClick={() => open({ kind: 'walletMove', mode: 'adjustment', currency: cur })}>Скоригувати</Button>
          </div>
        </div>
        {ledger.length ? (
          <ul>
            {ledger.map((m, i) => {
              const h = history.get(m.sourceId)
              return h ? <TxRow key={`${m.sourceId}-${i}`} item={h} only={cur} balanceAfter={m.balance} /> : null
            })}
          </ul>
        ) : (
          <EmptyState title={`Рухів у ${cur} ще немає`} text="Додайте кошти, щоб почати цей гаманець. Тут також з’являться доходи, витрати, обміни та погашення." />
        )}
      </Card>
    </div>
  )
}
