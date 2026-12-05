import { create } from 'zustand'
import type { Currency, Debt, DebtDirection, DebtPaymentTx, ExchangeTx, IncomeExpenseTx, AdjustmentTx, WalletMoveTx, SalaryType } from '../domain/types'

export type Sheet =
  | { kind: 'incomeExpense'; mode: 'income' | 'expense'; tx?: IncomeExpenseTx }
  | { kind: 'walletMove'; mode: 'deposit' | 'withdrawal' | 'adjustment'; currency: Currency; tx?: WalletMoveTx | AdjustmentTx }
  | { kind: 'exchange'; tx?: ExchangeTx; from?: Currency; to?: Currency }
  | { kind: 'debt'; debt?: Debt; direction?: DebtDirection }
  | { kind: 'repay'; debtId?: string; tx?: DebtPaymentTx }
  | { kind: 'debtProfile'; debtId: string }
  | { kind: 'categories' }
  | { kind: 'salaryAmount'; type: SalaryType }
  | { kind: 'salaryEdit'; tx: IncomeExpenseTx }

export interface ConfirmRequest {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  resolve(ok: boolean): void
}

export interface Toast { id: number; message: string; tone: 'success' | 'error' | 'info' }

interface UiState {
  sheets: (Sheet & { key: number })[]
  confirmReq: ConfirmRequest | null
  toasts: Toast[]
  open(s: Sheet): void
  close(): void
  closeAll(): void
  confirm(req: Omit<ConfirmRequest, 'resolve'>): Promise<boolean>
  answerConfirm(ok: boolean): void
  toast(message: string, tone?: Toast['tone']): void
  dismissToast(id: number): void
}

let seq = 1

export const useUi = create<UiState>((set, get) => ({
  sheets: [],
  confirmReq: null,
  toasts: [],
  open: (s) => set({ sheets: [...get().sheets, { ...s, key: seq++ }] }),
  close: () => set({ sheets: get().sheets.slice(0, -1) }),
  closeAll: () => set({ sheets: [] }),
  confirm: (req) =>
    new Promise<boolean>((resolve) => {
      get().confirmReq?.resolve(false)
      set({ confirmReq: { ...req, resolve } })
    }),
  answerConfirm: (ok) => {
    const r = get().confirmReq
    set({ confirmReq: null })
    r?.resolve(ok)
  },
  toast: (message, tone = 'success') => {
    const id = seq++
    set({ toasts: [...get().toasts, { id, message, tone }] })
    setTimeout(() => get().dismissToast(id), tone === 'error' ? 6000 : 3200)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}))

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Щось пішло не так. Спробуйте ще раз.')
