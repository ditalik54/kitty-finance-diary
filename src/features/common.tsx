import { isSalary } from '../domain/salary'
import { useRef, useState } from 'react'
import { CURRENCIES, type Currency, type Transaction } from '../domain/types'
import { Segmented } from '../components/ui'
import { errorMessage, useUi } from '../state/ui'
import { useStore } from '../state/store'
import type { HistoryItem } from '../domain/history'

/** Single-flight submit: a double tap can never save twice, and errors become readable feedback. */
export function useSubmit() {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const run = async (fn: () => Promise<void>) => {
    if (busy.current) return false
    busy.current = true
    setSaving(true)
    setError(null)
    try {
      await fn()
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  return { saving, error, setError, run }
}

/** Stable id for a form's record: re-submitting the same form overwrites instead of duplicating. */
export function useRecordId(existing?: string) {
  const [id] = useState(() => existing ?? crypto.randomUUID())
  return id
}

export function CurrencyPicker({ value, onChange, label = 'Гаманець', exclude }: { value: Currency; onChange(c: Currency): void; label?: string; exclude?: Currency }) {
  return (
    <Segmented
      ariaLabel={label}
      value={value}
      onChange={onChange}
      options={CURRENCIES.filter((c) => c !== exclude).map((c) => ({ value: c, label: c }))}
    />
  )
}

export function FormError({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <div role="alert" className="mt-4 rounded-2xl bg-[#fde8ee] dark:bg-[#4a1f2b] text-[#9c2f4f] dark:text-[#ffc0cf] px-4 py-3 text-[14px]">
      {error}
    </div>
  )
}

/** Edit / delete any history entry, opening the right form for its type. */
export function useRecordActions() {
  const open = useUi((s) => s.open)
  const confirm = useUi((s) => s.confirm)
  const toast = useUi((s) => s.toast)
  const { deleteTransaction, deleteDebt } = useStore.getState()
  const txs = useStore((s) => s.data.transactions)

  const editTx = (tx: Transaction) => {
    switch (tx.kind) {
      case 'income':
      case 'expense':
        if (isSalary(tx)) return open({ kind: 'salaryEdit', tx })
        return open({ kind: 'incomeExpense', mode: tx.kind, tx })
      case 'deposit':
      case 'withdrawal':
      case 'adjustment':
        return open({ kind: 'walletMove', mode: tx.kind, currency: tx.currency, tx })
      case 'exchange':
        return open({ kind: 'exchange', tx })
      case 'debt_payment':
        return open({ kind: 'repay', tx, debtId: tx.debtId })
    }
  }

  const edit = (item: HistoryItem) => (item.ref.type === 'tx' ? editTx(item.ref.tx) : open({ kind: 'debt', debt: item.ref.debt }))

  const remove = async (item: HistoryItem) => {
    if (item.ref.type === 'debt') {
      const debt = item.ref.debt
      const n = txs.filter((t) => t.kind === 'debt_payment' && t.debtId === debt.id).length
      const ok = await confirm({
        title: 'Видалити цей борг?',
        message: `Борг «${debt.person}»${n ? ` і погашення (${n})` : ''} буде видалено, а баланси гаманців перераховано. Цю дію не можна скасувати.`,
        confirmLabel: 'Видалити борг',
        danger: true,
      })
      if (!ok) return false
      try {
        await deleteDebt(debt.id)
        toast('Борг видалено')
        return true
      } catch (e) {
        toast(errorMessage(e), 'error')
        return false
      }
    }
    const tx = item.ref.tx
    const what = tx.kind === 'exchange' ? 'Цей обмін і обидва його рухи по гаманцях' : 'Цей запис'
    const ok = await confirm({
      title: 'Видалити цей запис?',
      message: `${what} буде видалено, а баланси перераховано. Цю дію не можна скасувати.`,
      confirmLabel: 'Видалити',
      danger: true,
    })
    if (!ok) return false
    try {
      await deleteTransaction(tx.id)
      toast('Запис видалено')
      return true
    } catch (e) {
      toast(errorMessage(e), 'error')
      return false
    }
  }

  return { edit, editTx, remove }
}
