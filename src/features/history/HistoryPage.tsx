import { useMemo, useState } from 'react'
import { Download, Search } from 'lucide-react'
import { Button, Card, EmptyState, PageHeader } from '../../components/ui'
import { PeriodFilter } from '../../components/PeriodFilter'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import { buildHistory } from '../../domain/history'
import { KIND_LABELS, type HistoryKind } from '../../domain/defaults'
import { historyCsv } from '../../domain/backup'
import { inRange, presetRange, today, type DateRange, type PeriodPreset } from '../../lib/dates'
import { CURRENCIES, type Currency } from '../../domain/types'
import { saveFile } from '../../storage/cloud'
import { TxRow } from './TxRow'

const PAGE = 50

export function HistoryPage() {
  const data = useStore((s) => s.data)
  const toast = useUi((s) => s.toast)
  const [q, setQ] = useState('')
  const [preset, setPreset] = useState<PeriodPreset>('all')
  const [custom, setCustom] = useState<DateRange>({ from: today().slice(0, 8) + '01', to: today() })
  const [cat, setCat] = useState('')
  const [cur, setCur] = useState<Currency | ''>('')
  const [kind, setKind] = useState<HistoryKind | ''>('')
  const [shown, setShown] = useState(PAGE)

  const all = useMemo(() => buildHistory(data), [data])
  const range = presetRange(preset, new Date(), custom)
  const cats = new Map(data.categories.map((c) => [c.id, c.name]))
  const needle = q.trim().toLowerCase()
  const list = all.filter(
    (h) =>
      inRange(h.date, range) &&
      (!cat || h.categoryId === cat) &&
      (!cur || h.currencies.includes(cur)) &&
      (!kind || h.kind === kind) &&
      (!needle ||
        [h.title, h.subtitle, h.note, KIND_LABELS[h.kind], h.categoryId ? cats.get(h.categoryId) : '', ...h.amounts.map((a) => a.amount.abs().toFixed(2)), h.faceValue?.amount.toFixed(2)]
          .join(' ')
          .toLowerCase()
          .includes(needle)),
  )
  const filtered = !!(needle || cat || cur || kind || preset !== 'all')

  const exportCsv = async () => {
    try {
      const r = await saveFile(`kitty-finance-history-${today()}.csv`, historyCsv(data), 'text/csv')
      if (r === 'saved') toast('CSV експортовано')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <div>
      <PageHeader title="Історія транзакцій" subtitle={`Записів у щоденнику: ${all.length}`} actions={<Button variant="soft" icon={<Download size={16} />} onClick={() => void exportCsv()} disabled={!all.length}>Експорт CSV</Button>} />
      <Card className="p-4 sm:p-5 mb-4 grid gap-3">
        <label className="relative block">
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
          <input type="search" className="field !pl-11" placeholder="Пошук за описом, людиною, сумою…" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE) }} aria-label="Пошук транзакцій" />
        </label>
        <PeriodFilter preset={preset} onPreset={(p) => { setPreset(p); setShown(PAGE) }} custom={custom} onCustom={setCustom} withAll />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select className="field" aria-label="Тип" value={kind} onChange={(e) => setKind(e.target.value as HistoryKind | '')}>
            <option value="">Усі типи</option>
            {Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="field" aria-label="Категорія" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">Усі категорії</option>
            <optgroup label="Витрати">{data.categories.filter((c) => c.type === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
            <optgroup label="Доходи">{data.categories.filter((c) => c.type === 'income').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          </select>
          <select className="field" aria-label="Валюта" value={cur} onChange={(e) => setCur(e.target.value as Currency | '')}>
            <option value="">Усі валюти</option>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        {filtered && (
          <div className="flex items-center justify-between text-[13px] text-muted">
            <span>Знайдено: {list.length}</span>
            <button type="button" className="font-semibold text-rose" onClick={() => { setQ(''); setPreset('all'); setCat(''); setCur(''); setKind('') }}>Скинути фільтри</button>
          </div>
        )}
      </Card>
      <Card className="px-5 sm:px-6 py-2">
        {list.length ? (
          <>
            <ul>{list.slice(0, shown).map((h) => <TxRow key={h.key} item={h} />)}</ul>
            {list.length > shown && (
              <div className="py-4 text-center"><Button variant="soft" onClick={() => setShown(shown + PAGE)}>Показати ще (залишилось {list.length - shown})</Button></div>
            )}
          </>
        ) : (
          <EmptyState title={all.length ? 'Нічого не знайдено' : 'Записів ще немає'} text={all.length ? 'Спробуйте інший запит або скиньте фільтри.' : 'Тут буде все, що ви запишете в щоденник.'} />
        )}
      </Card>
    </div>
  )
}
