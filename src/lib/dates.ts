import type { ISODate } from '../domain/types'

const pad = (n: number) => String(n).padStart(2, '0')

export const toISO = (d: Date): ISODate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export const today = (): ISODate => toISO(new Date())

/** Date-only strings are parsed as local dates (never UTC). */
export const fromISO = (s: ISODate): Date => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export const isValidISO = (s: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = fromISO(s)
  return toISO(d) === s
}

export type PeriodPreset = 'today' | 'week' | 'month' | 'prev_month' | 'year' | 'all' | 'custom'

export interface DateRange {
  from: ISODate | ''
  to: ISODate | ''
}

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  today: 'Сьогодні',
  week: 'Цей тиждень',
  month: 'Цей місяць',
  prev_month: 'Минулий місяць',
  year: 'Цей рік',
  all: 'Увесь час',
  custom: 'Свій період',
}

export function presetRange(p: PeriodPreset, now = new Date(), custom: DateRange = { from: '', to: '' }): DateRange {
  const y = now.getFullYear()
  const m = now.getMonth()
  switch (p) {
    case 'today':
      return { from: toISO(now), to: toISO(now) }
    case 'week': {
      const day = (now.getDay() + 6) % 7 // Monday-based week
      const start = new Date(y, m, now.getDate() - day)
      const end = new Date(y, m, now.getDate() - day + 6)
      return { from: toISO(start), to: toISO(end) }
    }
    case 'month':
      return { from: toISO(new Date(y, m, 1)), to: toISO(new Date(y, m + 1, 0)) }
    case 'prev_month':
      return { from: toISO(new Date(y, m - 1, 1)), to: toISO(new Date(y, m, 0)) }
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` }
    case 'all':
      return { from: '', to: '' }
    case 'custom':
      return custom
  }
}

export const inRange = (d: ISODate, r: DateRange): boolean => (!r.from || d >= r.from) && (!r.to || d <= r.to)

export function formatDate(s: ISODate, locale = 'uk-UA', opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }): string {
  if (!s) return ''
  return new Intl.DateTimeFormat(locale, opts).format(fromISO(s))
}

export const monthKey = (s: ISODate) => s.slice(0, 7)

export function lastMonths(n: number, now = new Date()): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    out.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`)
  }
  return out
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / 86400000)
}

/** Local wall-clock moment with its UTC offset, e.g. 2026-12-05T16:51:46+01:00. */
export function localStamp(d: Date = new Date()): string {
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const a = Math.abs(off)
  return `${toISO(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`
}

/** 'HH:MM' from a localStamp (the wall-clock time it was recorded at). */
export const stampTime = (s: string): string => s.slice(11, 16)

/** Rebuilds a stamp for a new local date and HH:MM, keeping the seconds where possible. */
export function restamp(date: ISODate, time: string, prev?: string): string {
  const [h, m] = time.split(':').map(Number)
  const sec = prev && prev.slice(11, 16) === time ? Number(prev.slice(17, 19)) || 0 : 0
  const d = fromISO(date)
  d.setHours(h || 0, m || 0, sec, 0)
  return localStamp(d)
}
