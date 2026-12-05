import { HandCoins, Pencil, Trash2 } from 'lucide-react'
import { Button, Modal, Progress, useFmt, cx } from '../../components/ui'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { debtState } from '../../domain/ledger'
import { buildHistory } from '../../domain/history'
import { TxRow } from '../history/TxRow'
import { useRecordActions } from '../common'

export const STATUS_LABEL = { active: 'Активний', overdue: 'Прострочений', paid: 'Повністю погашено' } as const

export const STATUS_STYLE = {
  active: 'bg-blush-soft text-rose',
  overdue: 'bg-[#fbe9d7] text-[#9a5a1c] dark:bg-[#4a341f] dark:text-[#f2c48e]',
  paid: 'bg-[#e3f1e8] text-[#3c7356] dark:bg-[#1f3a2b] dark:text-[#a3d9b8]',
}

export function DebtProfile({ debtId, onClose }: { debtId: string; onClose(): void }) {
  const data = useStore((s) => s.data)
  const open = useUi((s) => s.open)
  const f = useFmt()
  const { remove } = useRecordActions()
  const debt = data.debts.find((d) => d.id === debtId)
  if (!debt) {
    return (
      <Modal title="Борг" onClose={onClose}>
        <p className="text-muted py-6">Цього боргу більше не існує.</p>
      </Modal>
    )
  }
  const s = debtState(debt, data.transactions)
  const history = buildHistory({ ...data, debts: data.debts.filter((d) => d.id === debt.id), transactions: s.payments })
  const created = history.find((h) => h.kind === 'debt_created')!

  return (
    <Modal title={debt.person} onClose={onClose} wide>
      <div className="grid gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-surface-2 border border-line text-[12.5px] font-semibold">{debt.direction === 'i_owe' ? 'Мій борг' : 'Мені винні'}</span>
          <span className={cx('px-3 py-1 rounded-full text-[12.5px] font-semibold capitalize', STATUS_STYLE[s.status])}>{STATUS_LABEL[s.status]}</span>
          {debt.dueDate && <span className="text-[13px] text-muted">Повернути до {f.date(debt.dueDate)}</span>}
        </div>
        <div className="rounded-3xl paper border border-line p-5 grid gap-4">
          <div className="grid grid-cols-3 gap-3">
            <div><p className="text-[12.5px] text-muted">Усього</p><p className="num font-semibold">{f.money(debt.amount, debt.currency)}</p></div>
            <div><p className="text-[12.5px] text-muted">Погашено</p><p className="num font-semibold text-pos">{f.money(s.repaid, debt.currency)}</p></div>
            <div><p className="text-[12.5px] text-muted">Залишок</p><p className="num font-semibold text-rose">{f.money(s.remaining, debt.currency)}</p></div>
          </div>
          <Progress value={s.progress} />
          <p className="text-[13px] text-muted">{Math.round(s.progress * 100)}% погашено · створено {f.date(debt.createdDate)}{debt.description ? ` · ${debt.description}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.status !== 'paid' && <Button variant="primary" icon={<HandCoins size={16} />} onClick={() => open({ kind: 'repay', debtId: debt.id })}>Погасити борг</Button>}
          <Button variant="soft" icon={<Pencil size={16} />} onClick={() => open({ kind: 'debt', debt })}>Редагувати</Button>
          <Button variant="danger" icon={<Trash2 size={16} />} onClick={async () => { if (await remove(created)) onClose() }}>Видалити</Button>
        </div>
        <div>
          <h3 className="font-display text-[20px] font-semibold mb-1">Історія платежів</h3>
          {s.payments.length ? (
            <ul>
              {history.filter((h) => h.kind === 'debt_payment').map((h) => {
                const p = h.ref.type === 'tx' && h.ref.tx.kind === 'debt_payment' ? h.ref.tx : null
                return <TxRow key={h.key} item={{ ...h, title: p ? `${f.money(p.debtAmount, debt.currency)}${p.note ? ` · ${p.note}` : ''}` : h.title }} />
              })}
            </ul>
          ) : (
            <p className="text-[14px] text-muted py-3">Погашень ще немає.</p>
          )}
          <ul className="mt-2 opacity-80"><TxRow item={created} /></ul>
        </div>
      </div>
    </Modal>
  )
}
