import { ReceiptScanButton } from './ReceiptScan'
import { useMemo } from 'react'
import { Repeat } from 'lucide-react'
import { Button, Card, EmptyState, PageHeader, useFmt } from '../../components/ui'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { crossAverage, exchangeAverages, exchanges } from '../../domain/reports'
import { buildHistory } from '../../domain/history'
import { formatNumber } from '../../lib/money'
import { TxRow } from '../history/TxRow'

export function ExchangePage() {
  const data = useStore((s) => s.data)
  const open = useUi((s) => s.open)
  const f = useFmt()
  const avg = useMemo(() => exchangeAverages(data.transactions), [data.transactions])
  const cross = useMemo(() => crossAverage(data.transactions), [data.transactions])
  const list = useMemo(() => {
    const ids = new Set(exchanges(data.transactions).map((e) => e.id))
    return buildHistory(data).filter((h) => h.ref.type === 'tx' && ids.has(h.ref.tx.id))
  }, [data])
  const rate = (v: { toString(): string } | null) => (v ? formatNumber(v.toString(), f.locale, 4) : '—')

  return (
    <div>
      <PageHeader
        title="Обмін валют"
        subtitle="Кожен обмін переміщує гроші між двома гаманцями за точним курсом, який ви отримали. Це ніколи не дохід і не витрата."
        actions={<><ReceiptScanButton variant="outline" onResult={(g) => open({ kind: 'exchange', prefill: g })} /><Button variant="primary" icon={<Repeat size={16} />} onClick={() => open({ kind: 'exchange' })}>Записати обмін</Button></>}
      />
      <div className="grid sm:grid-cols-3 gap-3 mb-5">
        {(['USD', 'EUR'] as const).map((c) => (
          <Card key={c} className="p-5">
            <p className="text-[12.5px] font-bold text-rose tracking-wide mb-2">{c} у PLN</p>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-[14px]">
              <dt className="text-muted">Середній курс купівлі</dt>
              <dd className="num font-semibold" data-testid={`avg-buy-${c}`}>{rate(avg[c].buy)}</dd>
              <dt className="text-muted">Середній курс продажу</dt>
              <dd className="num font-semibold" data-testid={`avg-sell-${c}`}>{rate(avg[c].sell)}</dd>
              <dt className="text-muted">Останній курс</dt>
              <dd className="num">{rate(avg[c].last)}</dd>
            </dl>
            <p className="text-[12px] text-faint mt-2 num">
              Куплено {f.money(avg[c].boughtUnits, c)} · продано {f.money(avg[c].soldUnits, c)}
            </p>
          </Card>
        ))}
        <Card className="p-5">
          <p className="text-[12.5px] font-bold text-rose tracking-wide mb-2">EUR ↔ USD</p>
          <p className="text-[14px] text-muted">Середня кількість USD за 1 EUR</p>
          <p className="num font-semibold text-[20px]">{rate(cross)}</p>
          <p className="text-[12px] text-faint mt-2">Зважено за сумами, з ваших записаних обмінів.</p>
        </Card>
      </div>
      <Card className="p-5 sm:p-6">
        <h2 className="font-display text-[22px] font-semibold mb-1">Журнал обмінів</h2>
        {list.length ? (
          <ul>{list.map((h) => <TxRow key={h.key} item={h} />)}</ul>
        ) : (
          <EmptyState title="Обмінів ще немає" text="Запишіть обмін у канторі чи банку: курс розраховується з того, що ви продали та отримали." action={<Button variant="primary" onClick={() => open({ kind: 'exchange' })}>Записати перший обмін</Button>} />
        )}
      </Card>
    </div>
  )
}
