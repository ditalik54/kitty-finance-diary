import { D } from '../lib/money'
import type { IncomeExpenseTx, Transaction } from './types'
import { daysBetween } from '../lib/dates'

export type DupLevel = 'none' | 'low' | 'medium' | 'high'

export interface DupCandidate {
  /** Existing record (the first one of a split purchase). */
  tx: IncomeExpenseTx
  /** Total of that purchase (all records of a split summed). */
  total: string
  level: DupLevel
  score: number
  reasons: string[]
}

export interface DupQuery {
  amount: string
  currency: string
  merchant: string
  date: string
  time: string
  receiptNo: string
  txRef: string
  method: string
  docHash: string
}

/** Lower-case letters only, without Polish diacritics, for fuzzy merchant comparison. */
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9а-яіїєґ]+/g, '')

/** 0..1 similarity based on bigrams (Dice coefficient), robust to OCR typos and suffixes. */
export function similarity(a: string, b: string): number {
  const x = norm(a), y = norm(b)
  if (!x || !y) return 0
  if (x === y || x.includes(y) || y.includes(x)) return 1
  const grams = (s: string) => { const g = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); g.set(k, (g.get(k) ?? 0) + 1) } return g }
  const gx = grams(x), gy = grams(y)
  let inter = 0
  for (const [k, n] of gx) inter += Math.min(n, gy.get(k) ?? 0)
  return (2 * inter) / (x.length - 1 + y.length - 1 || 1)
}

const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

/**
 * Scores every existing expense against a newly scanned one. Several signals are
 * combined; amount + date alone is never "high". Nothing is merged or deleted here:
 * the caller only uses this to ask the user.
 */
export function findDuplicates(q: DupQuery, transactions: Transaction[], dismissed: Set<string> = new Set()): DupCandidate[] {
  // A split purchase is several records sharing scan.groupId: compare the whole purchase.
  const groups = new Map<string, IncomeExpenseTx[]>()
  for (const t of transactions) {
    if (t.kind !== 'expense') continue
    const key = t.scan?.groupId || t.id
    groups.set(key, [...(groups.get(key) ?? []), t])
  }
  const out: DupCandidate[] = []
  for (const list of groups.values()) {
    const tx = list[0]
    const total = list.reduce((a, t) => a.plus(D(t.amount)), D(0))
    const scan = tx.scan
    if (dismissed.has(pairKey(q.docHash, tx.scan?.groupId || tx.id))) continue
    const reasons: string[] = []
    let score = 0

    if (q.docHash && (scan?.docHash === q.docHash || scan?.linkedHashes?.includes(q.docHash))) {
      out.push({ tx, total: total.toFixed(2), level: 'high', score: 100, reasons: ['Це той самий файл, який уже завантажували'] })
      continue
    }
    const sameAmount = !!q.amount && total.equals(D(q.amount)) && q.currency === tx.currency
    if (!sameAmount) continue // different money can't be the same payment
    score += 30; reasons.push(`Та сама сума й валюта: ${total.toFixed(2)} ${tx.currency}`)

    const days = q.date ? Math.abs(daysBetween(q.date, tx.date)) : 99
    if (days === 0) { score += 25; reasons.push('Та сама дата') }
    else if (days <= 2) { score += 12; reasons.push(`Дати відрізняються на ${days} дн. (банк часто проводить платіж пізніше)`) }
    else if (days > 5) score -= 30

    const merchantA = scan?.merchant || tx.note
    const sim = q.merchant && merchantA ? similarity(q.merchant, merchantA) : 0
    if (sim >= 0.8) { score += 25; reasons.push(`Схожий продавець: «${merchantA}» і «${q.merchant}»`) }
    else if (sim >= 0.5) { score += 10; reasons.push(`Частково схожий продавець: «${merchantA}» і «${q.merchant}»`) }
    else if (q.merchant && merchantA) score -= 10

    if (q.time && scan?.time && days === 0) {
      const dm = Math.abs(minutes(q.time) - minutes(scan.time))
      if (dm <= 10) { score += 15; reasons.push(`Майже той самий час: ${scan.time} і ${q.time}`) }
      else if (dm > 90) { score -= 20; reasons.push(`Різний час: ${scan.time} і ${q.time}`) }
    }
    if (q.receiptNo && scan?.receiptNo) {
      if (q.receiptNo === scan.receiptNo) { score += 40; reasons.push(`Той самий номер чека ${q.receiptNo}`) }
      else { score -= 40; reasons.push('Різні номери чеків') }
    }
    if (q.txRef && scan?.txRef) {
      if (q.txRef === scan.txRef) { score += 40; reasons.push(`Той самий номер транзакції ${q.txRef}`) }
      else { score -= 40; reasons.push('Різні номери транзакцій') }
    }
    if (q.method && tx.method && q.method !== tx.method && !(q.method === 'card' && tx.method === 'transfer')) score -= 5

    let level: DupLevel = score >= 75 ? 'high' : score >= 50 ? 'medium' : score >= 35 ? 'low' : 'none'
    // Same money, same day, same shop: never decide silently, even when other details differ (scenario C).
    if (days === 0 && sim >= 0.8 && (level === 'low' || level === 'none')) level = 'medium'
    if (level !== 'none') out.push({ tx, total: total.toFixed(2), level, score, reasons })
  }
  return out.sort((a, b) => b.score - a.score)
}

/** Key of a (document, existing purchase) pair the user said are different. */
export const pairKey = (docHash: string, groupOrTxId: string) => `${docHash}|${groupOrTxId}`
