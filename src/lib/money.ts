import Decimal from 'decimal.js'
import type { Currency } from '../domain/types'

/** All money math goes through Decimal. Never use JS number arithmetic on amounts. */
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

export { Decimal }
export type Num = Decimal.Value

export const D = (v: Num | null | undefined): Decimal => {
  if (v === null || v === undefined || v === '') return new Decimal(0)
  try {
    return new Decimal(v)
  } catch {
    return new Decimal(0)
  }
}

export const ZERO = new Decimal(0)

export const sum = (values: Num[]): Decimal => values.reduce<Decimal>((acc, v) => acc.plus(D(v)), ZERO)

/** Amount stored with 2 decimal places. */
export const toMoney = (v: Num): string => D(v).toDecimalPlaces(2).toFixed(2)

/** Exchange rates stored with 6 decimal places (trailing zeros trimmed). */
export const toRate = (v: Num): string => D(v).toDecimalPlaces(6).toString()

/**
 * Parses what a person types: "1 980,50", "1980.5", "1,980.50", "1.980,50".
 * Returns null when it is not a valid number.
 */
export function parseAmount(input: string): Decimal | null {
  let s = (input ?? '').trim().replace(/[\s ']/g, '')
  if (!s) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // the separator that comes last is the decimal one
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (lastComma >= 0) {
    const commas = s.split(',').length - 1
    s = commas === 1 ? s.replace(',', '.') : s.replace(/,/g, '')
  } else {
    const dots = s.split('.').length - 1
    if (dots > 1) s = s.replace(/\./g, '')
  }
  if (!/^-?\d*\.?\d+$|^-?\d+\.$/.test(s)) return null
  try {
    return new Decimal(s)
  } catch {
    return null
  }
}

/** Validates a positive money amount with at most 2 decimals. */
export function validateAmount(input: string, opts: { allowZero?: boolean; allowNegative?: boolean } = {}): string | null {
  const v = parseAmount(input)
  if (v === null) return 'Введіть коректну суму'
  if (v.decimalPlaces() > 2) return 'Не більше 2 знаків після коми'
  if (!opts.allowNegative && v.isNegative()) return 'Сума не може бути від’ємною'
  if (!opts.allowZero && v.isZero()) return 'Сума має бути більшою за нуль'
  if (v.abs().greaterThan('1e12')) return 'Занадто велика сума'
  return null
}

export function validateRate(input: string): string | null {
  const v = parseAmount(input)
  if (v === null) return 'Введіть коректний курс'
  if (v.lessThanOrEqualTo(0)) return 'Курс має бути більшим за нуль'
  if (v.greaterThan(100000)) return 'Курс виглядає завеликим'
  return null
}

export const CURRENCY_META: Record<Currency, { name: string; symbol: string; flag: string }> = {
  PLN: { name: 'Польський злотий', symbol: 'zł', flag: 'PL' },
  USD: { name: 'Долар США', symbol: '$', flag: 'US' },
  EUR: { name: 'Євро', symbol: '€', flag: 'EU' },
}

export interface FormatOptions {
  locale?: string
  style?: 'symbol' | 'code'
  sign?: boolean
  decimals?: number
}

const fmtCache = new Map<string, Intl.NumberFormat>()

export function formatMoney(value: Num, currency: Currency, opts: FormatOptions = {}): string {
  const { locale = 'uk-UA', style = 'symbol', sign = false, decimals = 2 } = opts
  const key = `${locale}|${currency}|${style}|${sign}|${decimals}`
  let f = fmtCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: style === 'code' ? 'code' : 'narrowSymbol',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      signDisplay: sign ? 'exceptZero' : 'auto',
    })
    fmtCache.set(key, f)
  }
  // Rounded to the shown decimals with Decimal first, so display never drifts.
  return f.format(Number(D(value).toDecimalPlaces(decimals).toFixed(decimals)))
}

export function formatNumber(value: Num, locale = 'uk-UA', decimals = 4): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: decimals }).format(
    Number(D(value).toDecimalPlaces(decimals).toString()),
  )
}

/** Converts an amount between currencies using PLN-per-unit rates. */
export function convert(amount: Num, from: Currency, to: Currency, plnRates: Record<Currency, Num>): Decimal {
  if (from === to) return D(amount)
  const inPln = from === 'PLN' ? D(amount) : D(amount).times(D(plnRates[from]))
  if (to === 'PLN') return inPln
  const r = D(plnRates[to])
  return r.isZero() ? ZERO : inPln.dividedBy(r)
}
