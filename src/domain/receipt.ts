import type { Currency } from './types'
import { D, toMoney, toRate, type Decimal } from '../lib/money'

/** What could be read from a currency-exchange receipt. Everything is optional: the form shows it for review. */
export interface ReceiptGuess {
  from?: Currency
  to?: Currency
  sold?: string
  received?: string
  rate?: string
  date?: string
  location?: string
  /** True when the amounts and the rate agree with each other. */
  consistent: boolean
}

const CODE: Record<string, Currency> = { USD: 'USD', EUR: 'EUR', PLN: 'PLN', 'ZŁ': 'PLN', ZL: 'PLN', '$': 'USD', '€': 'EUR', ZLOTY: 'PLN', 'ЗЛ': 'PLN' }
const CUR_RE = /\b(USD|EUR|PLN|ZŁ|ZL|ZLOTY)\b|\$|€/g

interface Num { v: Decimal; raw: string; decimals: number; line: number }

/** Common OCR slips inside numbers (O→0, l/I→1, S→5, B→8) and stray spaces after separators. */
function cleanLine(s: string): string {
  const map: Record<string, string> = { O: '0', I: '1', L: '1', '|': '1', S: '5', B: '8' }
  return s
    .toUpperCase()
    // Inside number-like tokens (at least one real digit), fix letters that look like digits.
    .replace(/(?<![A-ZА-ЯІЇЄҐ])[\dOIL|SB]*\d[\dOIL|SB]*(?:[,.][\dOIL|SB]+)?(?![A-ZА-ЯІЇЄҐ])/g, (t) => t.replace(/[OIL|SB]/g, (c) => map[c]))
    .replace(/(\d)\s*([,.])\s*(\d)/g, '$1$2$3')
}

function numbersIn(line: string, idx: number): Num[] {
  const out: Num[] = []
  // 1 234,56 / 1.234,56 / 1,234.56 / 1234.5678 / 100
  const re = /(?<![\d/])(\d{1,3}(?:[ .,]\d{3})+|\d+)(?:[,.](\d{1,4}))?(?![\d/])/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) {
    let int = m[1], frac = m[2] ?? ''
    // "1,234" with no fraction is ambiguous: treat 3-digit groups as thousands.
    int = int.replace(/[ .,]/g, '')
    if (int.length > 9) continue
    const v = D(`${int}${frac ? '.' + frac : ''}`)
    out.push({ v, raw: m[0], decimals: frac.length, line: idx })
  }
  return out
}

function findDate(text: string): string | undefined {
  let m = text.match(/\b(20\d{2})[-./](\d{1,2})[-./](\d{1,2})\b/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = text.match(/\b(\d{1,2})[-./](\d{1,2})[-./](20\d{2})\b/)
  if (m) return iso(+m[3], +m[2], +m[1])
  return undefined
}
function iso(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function parseReceipt(text: string): ReceiptGuess {
  const rawLines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const lines = rawLines.map(cleanLine)
  const all = lines.join('\n')

  // Which currencies, and how often.
  const counts = new Map<Currency, number>()
  const lineCur: (Currency | undefined)[] = lines.map((l) => {
    let found: Currency | undefined
    for (const m of l.matchAll(CUR_RE)) {
      const c = CODE[m[0]]
      if (c) { counts.set(c, (counts.get(c) ?? 0) + 1); found ??= c }
    }
    return found
  })
  const foreign = (['USD', 'EUR'] as Currency[]).filter((c) => counts.has(c)).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
  const hasPln = counts.has('PLN') || /KANTOR|KURS|WYPŁ|WYPL|ZAPŁ|ZAPL/.test(all)

  // Direction words: the kantor's point of view on Polish receipts, the bank's on Ukrainian ones.
  const kantorBuys = /\bKUPNO\b|\bSKUP\b|КУПІВЛ|КУПІВЛЯ|ПОКУПКА|\bWE BUY\b/.test(all)
  const kantorSells = /SPRZEDA[ŻZ]|\bSPRZEDAZ\b|ПРОДАЖ|\bWE SELL\b/.test(all)

  const nums = lines.flatMap((l, i) => numbersIn(l, i)).filter((n) => !n.v.isZero())
  const isDateLike = (n: Num) => /\d{1,2}[-./]\d{1,2}[-./]\d{2,4}|\d{1,2}:\d{2}/.test(lines[n.line]) && n.decimals === 2 && n.v.lessThan(32)
  const rateLine = (i: number) => /KURS|RATE|КУРС/.test(lines[i])
  const rates = nums.filter((n) => n.v.greaterThan(0.1) && n.v.lessThan(10) && (n.decimals >= 3 || rateLine(n.line)) && !isDateLike(n))
  const amounts = nums.filter((n) => !rates.includes(n) && n.decimals <= 2 && !isDateLike(n) && !/NIP|TEL|NR\b|NO\.|№/.test(lines[n.line]))

  // Best triple: foreign × rate ≈ pln (within a cent or 0.2 %).
  let best: { a: Num; b: Num; r: Num; score: number } | null = null
  for (const r of rates) for (const a of amounts) for (const b of amounts) {
    if (a === b) continue
    const diff = a.v.times(r.v).minus(b.v).abs()
    if (diff.lessThanOrEqualTo(Decimal_max(D('0.05'), b.v.times('0.002')))) {
      const score = (rateLine(r.line) ? 2 : 0) + (lineCur[a.line] && lineCur[a.line] !== 'PLN' ? 1 : 0) + (lineCur[b.line] === 'PLN' ? 1 : 0) - diff.toNumber()
      if (!best || score > best.score) best = { a, b, r, score }
    }
  }

  const g: ReceiptGuess = { consistent: false, date: findDate(all) }
  const kantorLine = rawLines.find((l) => /KANTOR|ОБМІН|EXCHANGE/i.test(l))
  if (kantorLine) g.location = kantorLine.replace(/\s+/g, ' ').slice(0, 80)

  if (foreign.length >= 2 && !hasPln) {
    // Cross exchange (EUR ↔ USD): let the user fill the direction if words are missing.
    g.from = foreign[0]; g.to = foreign[1]
  } else {
    const fx = foreign[0] ?? (best && lineCur[best.a.line] !== 'PLN' ? lineCur[best.a.line] : undefined)
    if (fx) {
      // Kantor buys foreign → you sold foreign; kantor sells → you paid PLN.
      const youSellForeign = kantorBuys || !kantorSells
      g.from = youSellForeign ? fx : 'PLN'
      g.to = youSellForeign ? 'PLN' : fx
    }
  }

  if (best) {
    g.consistent = true
    const foreignAmt = toMoney(best.a.v), plnAmt = toMoney(best.b.v)
    if (g.from === 'PLN') {
      g.sold = plnAmt; g.received = foreignAmt; g.rate = toRate(D(1).dividedBy(best.r.v))
    } else {
      g.sold = foreignAmt; g.received = plnAmt; g.rate = toRate(best.r.v)
    }
    return g
  }

  // No consistent triple: take what is labelled and leave the rest to the user.
  const r = rates.find((n) => rateLine(n.line)) ?? rates[0]
  const fxAmt = amounts.find((n) => lineCur[n.line] && lineCur[n.line] !== 'PLN')
  const plnAmt = [...amounts].reverse().find((n) => lineCur[n.line] === 'PLN' || /WYPŁ|WYPL|ZAPŁ|ZAPL|WARTO|SUMA|RAZEM|ДО ВИДАЧІ|СУМА/.test(lines[n.line]))
  if (g.from === 'PLN') {
    if (plnAmt) g.sold = toMoney(plnAmt.v)
    if (fxAmt) g.received = toMoney(fxAmt.v)
    if (r) g.rate = toRate(D(1).dividedBy(r.v))
  } else {
    if (fxAmt) g.sold = toMoney(fxAmt.v)
    if (plnAmt) g.received = toMoney(plnAmt.v)
    if (r) g.rate = toRate(r.v)
  }
  if (g.sold && g.rate && !g.received) g.received = toMoney(D(g.sold).times(g.rate))
  return g
}

function Decimal_max(a: Decimal, b: Decimal) {
  return a.greaterThan(b) ? a : b
}

/** True when at least the pair and one amount were found. */
export const usefulGuess = (g: ReceiptGuess) => !!(g.from && g.to && (g.sold || g.received))
