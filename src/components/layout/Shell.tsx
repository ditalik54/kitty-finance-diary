import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Coins, ArrowLeftRight, BookOpen, HandCoins, Home, MoreHorizontal, Plus, Settings, Wallet, ReceiptText, CalendarClock, X, CheckCircle2, AlertCircle, Info } from 'lucide-react'
import { Bow, Button, Decor, IconButton, Modal, cx } from '../ui'
import { navigate, type Route } from '../../state/route'
import { TOAST_MS, useUi } from '../../state/ui'
import { useStore } from '../../state/store'
import { LockBadge } from '../../features/protection/Lock'
import { PictureDialog } from '../../features/settings/PictureDialog'

const NAV: { route: Route; label: string; short: string; icon: typeof Home }[] = [
  { route: 'dashboard', label: 'Головна', short: 'Головна', icon: Home },
  { route: 'salary', label: 'Зарплата', short: 'Зарплата', icon: Coins },
  { route: 'wallets', label: 'Гаманці', short: 'Гаманці', icon: Wallet },
  { route: 'money', label: 'Витрати та доходи', short: 'Витрати', icon: ReceiptText },
  { route: 'planned', label: 'Заплановані витрати', short: 'Плани', icon: CalendarClock },
  { route: 'exchange', label: 'Обмін валют', short: 'Обмін', icon: ArrowLeftRight },
  { route: 'debts', label: 'Борги', short: 'Борги', icon: HandCoins },
  { route: 'history', label: 'Історія транзакцій', short: 'Історія', icon: BookOpen },
  { route: 'preferences', label: 'Налаштування', short: 'Налаштування', icon: Settings },
]

function Logo({ onPicture }: { onPicture(): void }) {
  const avatar = useStore((s) => s.data.settings.avatar)
  return (
    <div className="flex items-center gap-2.5">
      <button type="button" onClick={onPicture} aria-label="Змінити заставку" title="Змінити заставку" className="relative grid place-items-center w-10 h-10 rounded-2xl bg-blush-soft overflow-hidden ring-1 ring-line hover:ring-rose transition-shadow flex-none">
        {avatar ? <img src={avatar} alt="" className="w-full h-full object-cover" /> : <Bow className="w-7 h-5" />}
      </button>
      <span className="leading-none">
        <span className="block font-display text-[22px] font-semibold">Kitty</span>
        <span className="block text-[11px] text-muted font-semibold tracking-wide">Фінансовий щоденник</span>
      </span>
    </div>
  )
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const [more, setMore] = useState(false)
  const [quick, setQuick] = useState(false)
  const [picture, setPicture] = useState(false)
  const open = useUi((s) => s.open)
  const demo = useStore((s) => s.data.settings.demoMode)
  const storageKind = useStore((s) => s.storageKind)
  const mobileMain: Route[] = ['dashboard', 'salary', 'money', 'planned', 'exchange', 'debts']

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_1fr]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col gap-6 sticky top-0 h-dvh px-5 py-7 border-r border-line bg-surface/60">
        <div className="flex items-center justify-between"><Logo onPicture={() => setPicture(true)} /><LockBadge /></div>
        <nav className="grid gap-1" aria-label="Головне меню">
          {NAV.map((n) => (
            <a
              key={n.route}
              href={`#${n.route}`}
              onClick={(e) => { e.preventDefault(); navigate(n.route) }}
              aria-current={route === n.route ? 'page' : undefined}
              className={cx('flex items-center gap-3 min-h-11 px-3.5 rounded-2xl text-[14.5px] font-semibold transition-colors', route === n.route ? 'bg-blush-soft text-rose' : 'text-muted hover:text-ink hover:bg-surface-2')}
            >
              <n.icon size={18} strokeWidth={1.8} />
              {n.label}
            </a>
          ))}
        </nav>
        <div className="mt-auto grid gap-3">
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setQuick(true)}>Новий запис</Button>
          <Decor><div className="pearls mx-2" /></Decor>
        </div>
      </aside>

      <div className="min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <header className="lg:hidden sticky top-0 z-30 safe-top bg-bg/85 backdrop-blur-md border-b border-line/70">
          <div className="flex items-center justify-between px-4 h-14">
            <Logo onPicture={() => setPicture(true)} />
            <div className="flex items-center gap-1">
            <LockBadge />
            <IconButton label="Новий запис" className="bg-rose !text-white dark:!text-[#2a1018] hover:!bg-rose-strong" onClick={() => setQuick(true)}><Plus size={20} /></IconButton>
            </div>
          </div>
        </header>

        {demo && (
          <div className="bg-blush-soft text-rose text-[13px] font-semibold text-center px-4 py-2">
            Демо-режим: щоденник показує зразкові дані. <a className="underline" href="#preferences">Вийти з демо в Налаштуваннях</a>
          </div>
        )}
        {storageKind === 'memory' && (
          <div className="bg-[#fbe9d7] text-[#8a4f17] text-[13px] font-semibold text-center px-4 py-2">Цей браузер блокує сховище: дані зникнуть після закриття сторінки. Завантажте резервну копію в Налаштуваннях.</div>
        )}

        <main className="flex-1 w-full max-w-[1180px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 lg:pt-9 pb-28 lg:pb-12" key={route}>
          <div className="anim-rise">{children}</div>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Головне меню" className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/92 backdrop-blur-md border-t border-line safe-bottom">
        <div className="grid grid-cols-7 px-0.5 pt-1.5">
          {NAV.filter((n) => mobileMain.includes(n.route)).map((n) => (
            <a key={n.route} href={`#${n.route}`} onClick={(e) => { e.preventDefault(); navigate(n.route) }} aria-current={route === n.route ? 'page' : undefined} className={cx('flex flex-col items-center gap-0.5 min-h-12 justify-center rounded-xl text-[10.5px] font-semibold min-w-0', route === n.route ? 'text-rose' : 'text-muted')}>
              <n.icon size={21} strokeWidth={route === n.route ? 2.1 : 1.7} />
              {n.short}
            </a>
          ))}
          <button type="button" onClick={() => setMore(true)} className={cx('flex flex-col items-center gap-0.5 min-h-12 justify-center rounded-xl text-[10.5px] font-semibold min-w-0', !mobileMain.includes(route) ? 'text-rose' : 'text-muted')}>
            <MoreHorizontal size={21} strokeWidth={1.7} />
            Ще
          </button>
        </div>
      </nav>

      {more && (
        <Modal title="Ще" onClose={() => setMore(false)}>
          <div className="grid gap-2 pb-2">
            {NAV.filter((n) => !mobileMain.includes(n.route)).map((n) => (
              <button key={n.route} type="button" onClick={() => { setMore(false); navigate(n.route) }} className={cx('flex items-center gap-3 min-h-12 px-4 rounded-2xl text-[15px] font-semibold text-left', route === n.route ? 'bg-blush-soft text-rose' : 'bg-surface-2')}>
                <n.icon size={19} /> {n.label}
              </button>
            ))}
          </div>
        </Modal>
      )}

      {picture && <PictureDialog onClose={() => setPicture(false)} />}

      {quick && (
        <Modal title="Новий запис" onClose={() => setQuick(false)}>
          <div className="grid grid-cols-2 gap-2 pb-2">
            {[
              { label: 'Сканувати чек чи скріншот', run: () => open({ kind: 'scanExpense' }) },
              { label: 'Витрата', run: () => open({ kind: 'incomeExpense', mode: 'expense' }) },
              { label: 'Дохід', run: () => open({ kind: 'incomeExpense', mode: 'income' }) },
              { label: 'Обмін валют', run: () => open({ kind: 'exchange' }) },
              { label: 'Погасити борг', run: () => open({ kind: 'repay' }) },
              { label: 'Новий борг', run: () => open({ kind: 'debt' }) },
              { label: 'Запланована витрата', run: () => open({ kind: 'planned' }) },
              { label: 'Поповнити гаманець', run: () => open({ kind: 'walletMove', mode: 'deposit', currency: 'PLN' }) },
              { label: 'Зняти кошти', run: () => open({ kind: 'walletMove', mode: 'withdrawal', currency: 'PLN' }) },
              { label: 'Скоригувати баланс', run: () => open({ kind: 'walletMove', mode: 'adjustment', currency: 'PLN' }) },
            ].map((q) => (
              <button key={q.label} type="button" onClick={() => { setQuick(false); q.run() }} className="min-h-14 px-4 rounded-2xl bg-surface-2 border border-line hover:border-rose text-left font-semibold text-[14.5px]">
                {q.label}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

export function ConfirmHost() {
  const req = useUi((s) => s.confirmReq)
  const answer = useUi((s) => s.answerConfirm)
  if (!req) return null
  return (
    <Modal
      title={req.title}
      onClose={() => answer(false)}
      footer={
        <>
          <Button variant="ghost" onClick={() => answer(false)}>Скасувати</Button>
          <Button variant={req.danger ? 'danger' : 'primary'} onClick={() => answer(true)}>{req.confirmLabel ?? 'Підтвердити'}</Button>
        </>
      }
    >
      <p className="text-[15px] text-muted pb-2">{req.message}</p>
    </Modal>
  )
}

/** Seconds left, shown inside a ring that empties as the toast runs out. */
function ToastCountdown({ expiresAt }: { expiresAt: number }) {
  const left = useTimeLeft(expiresAt)
  const r = 13
  const c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 32 32" className="w-8 h-8 -rotate-90" aria-hidden>
      <circle cx="16" cy="16" r={r} fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="2.5" />
      <circle cx="16" cy="16" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - left / TOAST_MS)} style={{ transition: 'stroke-dashoffset .25s linear' }} />
      <text x="16" y="16" transform="rotate(90 16 16)" textAnchor="middle" dominantBaseline="central" fontSize="12" fontWeight="700" fill="currentColor">{Math.ceil(left / 1000)}</text>
    </svg>
  )
}

/** Thin bar along the bottom edge that shrinks with the countdown. */
function ToastTimer({ expiresAt }: { expiresAt: number }) {
  const left = useTimeLeft(expiresAt)
  return <span aria-hidden className="absolute left-0 bottom-0 h-[3px] bg-current opacity-30" style={{ width: `${(left / TOAST_MS) * 100}%`, transition: 'width .25s linear' }} />
}

function useTimeLeft(expiresAt: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  return Math.max(0, expiresAt - now)
}

export function ToastHost() {
  const toasts = useUi((s) => s.toasts)
  const dismiss = useUi((s) => s.dismissToast)
  return createPortal(
    <div className="fixed z-[60] left-1/2 -translate-x-1/2 top-3 lg:top-auto lg:bottom-6 grid gap-2 w-[min(92vw,420px)] pointer-events-none" aria-live="polite">
      {toasts.slice(-1).map((t) => {
        const Icon = t.tone === 'error' ? AlertCircle : t.tone === 'info' ? Info : CheckCircle2
        return (
          <div key={t.id} role={t.tone === 'error' ? 'alert' : 'status'} className={cx('relative overflow-hidden pointer-events-auto flex items-center gap-3 rounded-2xl px-4 py-3 shadow-xl anim-sheet text-[14px] font-semibold', t.tone === 'error' ? 'bg-[#7a2440] text-white' : 'bg-ink text-bg')}>
            <ToastTimer expiresAt={t.expiresAt} />
            <Icon size={18} className="flex-none" />
            <span className="flex-1">{t.message}</span>
            {t.action && (
              <button type="button" onClick={() => { dismiss(t.id); t.action!.run() }} className="flex-none -my-1 px-3 min-h-8 rounded-full ring-1 ring-current/30 hover:ring-current/60 text-[13px] font-semibold">
                {t.action.label}
              </button>
            )}
            <span className="flex-none -my-1 opacity-80"><ToastCountdown expiresAt={t.expiresAt} /></span>
            <button type="button" aria-label="Закрити" onClick={() => dismiss(t.id)} className="grid place-items-center w-7 h-7 -my-1 -mr-1.5 flex-none opacity-70 hover:opacity-100"><X size={16} /></button>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}
