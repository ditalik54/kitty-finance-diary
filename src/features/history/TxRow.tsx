import { useState } from 'react'
import { ScanLine, ArrowDownLeft, ArrowUpRight, Repeat, HandCoins, Scale, PiggyBank, Wallet, ScrollText, Pencil, Trash2, ChevronDown } from 'lucide-react'
import { cx, useFmt, Button } from '../../components/ui'
import type { HistoryItem } from '../../domain/history'
import { KIND_LABELS } from '../../domain/defaults'
import { useRecordActions } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { D, type Decimal } from '../../lib/money'
import type { Currency } from '../../domain/types'

const ICONS = {
  income: ArrowDownLeft,
  expense: ArrowUpRight,
  deposit: PiggyBank,
  withdrawal: Wallet,
  adjustment: Scale,
  exchange: Repeat,
  debt_payment: HandCoins,
  debt_created: ScrollText,
}

export function TxRow({ item, compact, only, balanceAfter }: { item: HistoryItem; compact?: boolean; only?: Currency; balanceAfter?: Decimal }) {
  const f = useFmt()
  const [open, setOpen] = useState(false)
  const { edit, remove } = useRecordActions()
  const cats = useStore((s) => s.data.categories)
  const Icon = ICONS[item.kind]
  const cat = item.categoryId ? cats.find((c) => c.id === item.categoryId) : undefined
  const openUi = useUi((s) => s.open)
  const scanTx = item.ref.type === 'tx' && item.ref.tx.kind === 'expense' && item.ref.tx.scan ? item.ref.tx : null
  const details = item.ref.type === 'tx' && (item.ref.tx.kind === 'income' || item.ref.tx.kind === 'expense') ? item.ref.tx.details : ''

  return (
    <li className="border-b border-line last:border-0">
      <button type="button" className="w-full flex items-center gap-3 py-3 text-left group" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="relative grid place-items-center w-10 h-10 rounded-2xl bg-blush-soft text-rose flex-none">
          <Icon size={18} strokeWidth={1.8} />
          {cat && <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-surface" style={{ background: cat.color }} />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-[14.5px] truncate">{item.title}</span>
          <span className="block text-[12.5px] text-muted truncate">
            {f.date(item.date, { day: 'numeric', month: 'short' })} · {compact ? KIND_LABELS[item.kind] : item.subtitle}
          </span>
        </span>
        <span className="text-right flex-none">
          {item.amounts.length ? (
            item.amounts.filter((a) => !only || a.currency === only).map((a, i) => (
              <span key={i} className={cx('block num font-semibold text-[14.5px]', a.amount.isPositive() && !a.amount.isZero() ? 'text-pos' : 'text-ink')}>
                {f.money(a.amount, a.currency, { sign: true })}
              </span>
            ))
          ) : item.faceValue ? (
            <span className="block num font-semibold text-[14.5px] text-muted">{f.money(item.faceValue.amount, item.faceValue.currency)}</span>
          ) : null}
          {balanceAfter && only && <span className="block num text-[11.5px] text-faint">{f.money(balanceAfter, only)}</span>}
        </span>
        <ChevronDown size={16} className={cx('text-faint transition-transform flex-none', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="pb-3 pl-13 pr-1 anim-rise">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px] mb-3">
            <dt className="text-muted">Тип</dt><dd>{KIND_LABELS[item.kind]}</dd>
            <dt className="text-muted">Дата</dt><dd>{f.date(item.date, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</dd>
            {item.faceValue && <><dt className="text-muted">Сума боргу</dt><dd className="num">{f.money(item.faceValue.amount, item.faceValue.currency)}</dd></>}
            <dt className="text-muted">Деталі</dt><dd>{item.subtitle}</dd>
            {item.ref.type === 'tx' && item.ref.tx.kind === 'exchange' && (
              <><dt className="text-muted">Курс</dt><dd className="num">1 {item.ref.tx.fromCurrency} = {D(item.ref.tx.rate).toString()} {item.ref.tx.toCurrency}</dd></>
            )}
            {item.note && <><dt className="text-muted">Нотатка</dt><dd className="break-words">{item.note}</dd></>}
            {details && <><dt className="text-muted">Додатково</dt><dd className="break-words">{details}</dd></>}
            {scanTx?.scan && <><dt className="text-muted">Скановано</dt><dd>{{ receipt: 'чек', bank: 'банківський скріншот', online: 'онлайн-покупка' }[scanTx.scan.docType]}{scanTx.scan.time ? `, ${scanTx.scan.time}` : ''}{scanTx.scan.receiptNo ? ` · чек № ${scanTx.scan.receiptNo}` : ''}</dd></>}
          </dl>
          <div className="flex gap-2">
            {scanTx && <Button size="sm" variant="outline" icon={<ScanLine size={14} />} onClick={() => openUi({ kind: 'scanDoc', tx: scanTx })}>Документ</Button>}
            <Button size="sm" variant="soft" icon={<Pencil size={14} />} onClick={() => edit(item)}>Редагувати</Button>
            <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={() => void remove(item)}>Видалити</Button>
          </div>
        </div>
      )}
    </li>
  )
}
