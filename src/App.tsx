import { startTelegramSync } from './lib/telegram'
import { primeAudioOnFirstTouch } from './lib/meowSound'
import { MemeHost } from './components/layout/MemeHost'
import { useEffect } from 'react'
import { useStore } from './state/store'
import { useUi } from './state/ui'
import { useRoute } from './state/route'
import { ConfirmHost, Shell, ToastHost } from './components/layout/Shell'
import { Bow } from './components/ui'
import { Dashboard } from './features/dashboard/Dashboard'
import { WalletsPage } from './features/wallets/WalletsPage'
import { MoneyPage } from './features/money/MoneyPage'
import { ExchangePage } from './features/exchange/ExchangePage'
import { DebtsPage } from './features/debts/DebtsPage'
import { HistoryPage } from './features/history/HistoryPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { IncomeExpenseForm } from './features/money/IncomeExpenseForm'
import { WalletMoveForm } from './features/wallets/WalletMoveForm'
import { ExchangeForm } from './features/exchange/ExchangeForm'
import { DebtForm } from './features/debts/DebtForm'
import { RepayForm } from './features/debts/RepayForm'
import { DebtProfile } from './features/debts/DebtProfile'
import { SalaryAmountForm, SalaryEditForm } from './features/salary/SalaryForms'
import { ScanDocViewer, ScanExpense } from './features/scan/ScanExpense'
import { UpdateBanner } from './components/layout/UpdateBanner'
import { LockHost } from './features/protection/Lock'
import { SalaryPage } from './features/salary/SalaryPage'
import { PlannedPage } from './features/planned/PlannedPage'
import { PlannedForm } from './features/planned/PlannedForm'
import { CategoryManager } from './features/settings/CategoryManager'

primeAudioOnFirstTouch()
let telegramStarted = false

function useTheme() {
  const theme = useStore((s) => s.data.settings.theme)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches)
      document.documentElement.classList.toggle('dark', dark)
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1b1316' : '#fffaf7')
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
}

function SheetHost() {
  const sheets = useUi((s) => s.sheets)
  const close = useUi((s) => s.close)
  return (
    <>
      {sheets.map((s) => {
        switch (s.kind) {
          case 'incomeExpense': return <IncomeExpenseForm key={s.key} mode={s.mode} tx={s.tx} onClose={close} />
          case 'walletMove': return <WalletMoveForm key={s.key} mode={s.mode} currency={s.currency} tx={s.tx} onClose={close} />
          case 'exchange': return <ExchangeForm key={s.key} tx={s.tx} from={s.from} to={s.to} prefill={s.prefill} onClose={close} />
          case 'debt': return <DebtForm key={s.key} debt={s.debt} direction={s.direction} onClose={close} />
          case 'repay': return <RepayForm key={s.key} debtId={s.debtId} tx={s.tx} onClose={close} />
          case 'debtProfile': return <DebtProfile key={s.key} debtId={s.debtId} onClose={close} />
          case 'categories': return <CategoryManager key={s.key} onClose={close} />
          case 'salaryAmount': return <SalaryAmountForm key={s.key} type={s.type} onClose={close} />
          case 'scanExpense': return <ScanExpense key={s.key} docType={s.docType} onClose={close} />
          case 'scanDoc': return <ScanDocViewer key={s.key} tx={s.tx} onClose={close} />
          case 'salaryEdit': return <SalaryEditForm key={s.key} tx={s.tx} onClose={close} />
          case 'planned': return <PlannedForm key={s.key} plan={s.plan} onClose={close} />
        }
      })}
    </>
  )
}

export default function App() {
  const ready = useStore((s) => s.ready)
  const loadError = useStore((s) => s.loadError)
  const route = useRoute()
  useTheme()

  useEffect(() => {
    void useStore.getState().init()
  }, [])

  // Live NBP rates: on start, every 30 minutes, and whenever the app comes back to the foreground.
  useEffect(() => {
    if (!ready || telegramStarted) return
    telegramStarted = true
    // After every saved change: a JSON backup and a short note to the linked Telegram, in the background.
    startTelegramSync(
      (fn) => useStore.subscribe((st, prev) => { if (prev.ready && st.data !== prev.data) fn(st.data, prev.data) }),
      () => useStore.getState().data,
      () => (useStore.getState().data.settings.autoRates ? useStore.getState().refreshRates() : Promise.resolve()),
    )
  }, [ready])

  const autoRates = useStore((s) => s.data.settings.autoRates)
  useEffect(() => {
    if (!ready || !autoRates) return
    const run = () => { if (document.visibilityState === 'visible') void useStore.getState().refreshRates() }
    run()
    const t = setInterval(run, 30 * 60 * 1000)
    document.addEventListener('visibilitychange', run)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', run) }
  }, [ready, autoRates])

  if (!ready) {
    return (
      <div className="min-h-dvh grid place-items-center">
        <div className="text-center anim-fade">
          <Bow className="w-16 h-11 mx-auto mb-3" />
          <p className="font-display text-[24px] font-semibold">Kitty Finance Diary</p>
          <p className="text-muted text-[14px]">Відкриваємо щоденник…</p>
        </div>
      </div>
    )
  }
  if (loadError) {
    return (
      <div className="min-h-dvh grid place-items-center p-6 text-center">
        <div>
          <p className="font-display text-[26px] font-semibold">Не вдалося відкрити щоденник</p>
          <p className="text-muted mt-2">{loadError}</p>
        </div>
      </div>
    )
  }

  const Page = { dashboard: Dashboard, salary: SalaryPage, wallets: WalletsPage, money: MoneyPage, exchange: ExchangePage, debts: DebtsPage, planned: PlannedPage, history: HistoryPage, preferences: SettingsPage }[route]
  return (
    <>
      <Shell route={route}>
        <Page />
      </Shell>
      <SheetHost />
      <ConfirmHost />
      <LockHost />
      <UpdateBanner />
      <ToastHost />
      <MemeHost />
    </>
  )
}
