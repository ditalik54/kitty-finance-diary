import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useStore } from '../../state/store'
import { formatMoney, type Num } from '../../lib/money'
import type { Currency } from '../../domain/types'
import { formatDate } from '../../lib/dates'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------- formatting hooks ---------- */

export function useFmt() {
  const s = useStore((st) => st.data.settings)
  return {
    money: (v: Num, c: Currency, o: { sign?: boolean; decimals?: number } = {}) => formatMoney(v, c, { locale: s.locale, style: s.currencyStyle, ...o }),
    date: (d: string, o?: Intl.DateTimeFormatOptions) => formatDate(d, 'uk-UA', o),
    locale: s.locale,
  }
}

/* ---------- decorative ---------- */

export function Bow({ className = 'w-6 h-6', tone = 'rose' }: { className?: string; tone?: 'rose' | 'blush' }) {
  const fill = tone === 'rose' ? 'var(--rose)' : 'var(--blush)'
  return (
    <svg viewBox="0 0 48 32" className={className} aria-hidden="true">
      <path d="M24 15C18 6 7 2 4 7s4 13 20 8z" fill={fill} opacity=".92" />
      <path d="M24 15c6-9 17-13 20-8s-4 13-20 8z" fill={fill} opacity=".92" />
      <path d="M22 17l-6 13 4-1 2 3 3-14zM26 17l6 13-4-1-2 3-3-14z" fill={fill} opacity=".7" />
      <ellipse cx="24" cy="15.5" rx="3.6" ry="3.2" fill="var(--rose-strong)" />
      <path d="M8 8c3 0 8 2 12 6" stroke="#fff" strokeOpacity=".45" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </svg>
  )
}

export function Decor({ children }: { children: ReactNode }) {
  const on = useStore((s) => s.data.settings.decorations)
  return on ? <>{children}</> : null
}

/* ---------- layout ---------- */

export function Card({ children, className, as: As = 'section' }: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' }) {
  return <As className={cx('rounded-3xl bg-surface border border-line shadow-soft', className)}>{children}</As>
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 mb-5 anim-rise">
      <div>
        <h1 className="font-display text-[34px] leading-[1.05] font-semibold text-ink tracking-[-0.01em]">{title}</h1>
        {subtitle && <p className="text-muted mt-1 text-[14px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-3">
      <h2 className="font-display text-[22px] font-semibold leading-tight">{children}</h2>
      {action}
    </div>
  )
}

/* ---------- buttons ---------- */

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'soft' | 'ghost' | 'danger' | 'outline'; size?: 'sm' | 'md'; icon?: ReactNode }

export function Button({ variant = 'soft', size = 'md', icon, className, children, type = 'button', ...rest }: BtnProps) {
  return (
    <button
      type={type}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background,color,transform,box-shadow] active:scale-[.98] disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap',
        size === 'md' ? 'min-h-11 px-5 text-[14.5px]' : 'min-h-9 px-3.5 text-[13.5px]',
        variant === 'primary' && 'bg-rose text-white dark:text-[#2a1018] hover:bg-rose-strong shadow-[0_6px_16px_-8px_var(--rose)]',
        variant === 'soft' && 'bg-blush-soft text-rose hover:bg-blush',
        variant === 'ghost' && 'text-muted hover:text-rose hover:bg-blush-soft',
        variant === 'outline' && 'border border-line bg-surface text-ink hover:border-rose hover:text-rose',
        variant === 'danger' && 'bg-[#fbe4e8] text-[#a3324f] hover:bg-[#f6ccd5] dark:bg-[#4a1f2b] dark:text-[#ffb3c4]',
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cx('inline-grid place-items-center w-10 h-10 rounded-full text-muted hover:text-rose hover:bg-blush-soft transition-colors', className)} {...rest}>
      {children}
    </button>
  )
}

/* ---------- form controls ---------- */

export function Field({ label, error, hint, children, className }: { label: string; error?: string | null; hint?: ReactNode; children: (id: string) => ReactNode; className?: string }) {
  const id = useId()
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-semibold text-muted">
        {label}
      </label>
      {children(id)}
      {error ? <p className="text-[13px] text-[#c0476a] dark:text-[#ff9fb8]" role="alert">{error}</p> : hint ? <p className="text-[13px] text-faint">{hint}</p> : null}
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options, ariaLabel, className }: { value: T; onChange(v: NoInfer<T>): void; options: { value: NoInfer<T>; label: ReactNode }[]; ariaLabel: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cx('inline-flex p-1 rounded-full bg-blush-soft gap-1 max-w-full scroll-x', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'min-h-9 px-3.5 rounded-full text-[13.5px] font-semibold whitespace-nowrap transition-colors flex-none',
            value === o.value ? 'bg-surface text-rose shadow-soft' : 'text-muted hover:text-rose',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange(v: boolean): void; label: string; description?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-4 text-left min-h-11">
      <span>
        <span className="block font-semibold text-[14.5px]">{label}</span>
        {description && <span className="block text-[13px] text-muted">{description}</span>}
      </span>
      <span className={cx('relative w-11 h-6.5 rounded-full transition-colors flex-none', checked ? 'bg-rose' : 'bg-line')}>
        <span className={cx('absolute top-0.5 left-0.5 w-5.5 h-5.5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4.5')} />
      </span>
    </button>
  )
}

/* ---------- money display ---------- */

export function Money({ value, currency, sign, className, decimals }: { value: Num; currency: Currency; sign?: boolean; className?: string; decimals?: number }) {
  const f = useFmt()
  return <span className={cx('num', className)}>{f.money(value, currency, { sign, decimals })}</span>
}

export function CurrencyChip({ c, className }: { c: Currency; className?: string }) {
  return <span className={cx('inline-grid place-items-center rounded-full bg-blush-soft text-rose font-bold text-[11px] tracking-wide w-9 h-9 flex-none', className)}>{c}</span>
}

export function Progress({ value, className }: { value: number; className?: string }) {
  const pct = Math.max(0, Math.min(100, value * 100))
  return (
    <div className={cx('relative h-2.5 rounded-full bg-blush-soft', className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <div className="h-full rounded-full bg-gradient-to-r from-blush to-rose transition-[width] duration-500" style={{ width: `${pct}%` }} />
      {pct > 0 && <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white border border-blush shadow-sm" style={{ left: `${Math.max(pct, 3)}%` }} />}
    </div>
  )
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center px-6 py-10 gap-2">
      <Decor>
        <Bow className="w-12 h-8 mb-1" tone="blush" />
      </Decor>
      <p className="font-display text-[21px] font-semibold">{title}</p>
      <p className="text-muted text-[14px] max-w-[34ch]">{text}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

/* ---------- modal ---------- */

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    const first = panel.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])')
    if (first && window.matchMedia('(pointer: fine)').matches) first.focus()
    else panel.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
      prev?.focus?.()
    }
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-[#3a1f2a]/30 backdrop-blur-[2px] anim-fade" onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          'relative w-full bg-surface rounded-t-[28px] sm:rounded-[28px] shadow-2xl anim-sheet flex flex-col max-h-[92dvh] outline-none',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
        )}
      >
        <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3">
          <h2 className="font-display text-[26px] font-semibold leading-tight">{title}</h2>
          <IconButton label="Закрити" data-close onClick={onClose}>
            <X size={20} />
          </IconButton>
        </div>
        <div className="overflow-y-auto px-6 pb-4 flex-1">{children}</div>
        {footer && <div className="px-6 pt-3 pb-5 border-t border-line flex flex-wrap justify-end gap-2 safe-bottom">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
