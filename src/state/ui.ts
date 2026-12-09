import { create } from 'zustand'
import { useStore } from './store'
import type { ReceiptGuess } from '../domain/receipt'
import type { Currency, Debt, DebtDirection, DebtPaymentTx, ExchangeTx, IncomeExpenseTx, AdjustmentTx, WalletMoveTx, PlannedExpense, SalaryType, ScanDocType } from '../domain/types'

export type Sheet =
  | { kind: 'incomeExpense'; mode: 'income' | 'expense'; tx?: IncomeExpenseTx }
  | { kind: 'walletMove'; mode: 'deposit' | 'withdrawal' | 'adjustment'; currency: Currency; tx?: WalletMoveTx | AdjustmentTx }
  | { kind: 'exchange'; tx?: ExchangeTx; from?: Currency; to?: Currency; prefill?: ReceiptGuess }
  | { kind: 'debt'; debt?: Debt; direction?: DebtDirection }
  | { kind: 'repay'; debtId?: string; tx?: DebtPaymentTx }
  | { kind: 'debtProfile'; debtId: string }
  | { kind: 'categories' }
  | { kind: 'salaryAmount'; type: SalaryType }
  | { kind: 'scanExpense'; docType?: ScanDocType }
  | { kind: 'scanDoc'; tx: IncomeExpenseTx }
  | { kind: 'salaryEdit'; tx: IncomeExpenseTx }
  | { kind: 'planned'; plan?: PlannedExpense }

export interface ConfirmRequest {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  resolve(ok: boolean): void
}

export interface Toast { id: number; message: string; tone: 'success' | 'error' | 'info'; action?: { label: string; run(): void }; expiresAt: number }

interface UiState {
  sheets: (Sheet & { key: number })[]
  confirmReq: ConfirmRequest | null
  toasts: Toast[]
  open(s: Sheet): void
  close(): void
  closeAll(): void
  confirm(req: Omit<ConfirmRequest, 'resolve'>): Promise<boolean>
  answerConfirm(ok: boolean): void
  toast(message: string, tone?: Toast['tone'], action?: Toast['action']): void
  dismissToast(id: number): void
}

let seq = 1
export const TOAST_MS = 5000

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
  toast: (message, tone = 'success', action) => {
    const id = seq++
    // A success toast right after a change offers to undo it.
    const undo = useStore.getState().undo
    if (!action && tone === 'success' && undo && Date.now() - undo.at < 2000) {
      action = {
        label: 'Скасувати',
        run: () => {
          useStore.getState().undoLast().then(
            () => get().toast('Зміну скасовано', 'info'),
            (e) => get().toast(errorMessage(e), 'error'),
          )
        },
      }
    }
    // Only one toast at a time: a new one replaces the previous, so they never pile up or repeat.
    set({ toasts: [{ id, message, tone, action, expiresAt: Date.now() + TOAST_MS }] })
    setTimeout(() => get().dismissToast(id), TOAST_MS)
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}))

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Щось пішло не так. Спробуйте ще раз.')
