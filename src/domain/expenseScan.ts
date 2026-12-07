import { D, toMoney, type Decimal } from '../lib/money'
import type { ScanDocType } from './types'

/**
 * Reads an expense from OCR text of a receipt, a bank-app screenshot or an online
 * order confirmation. Nothing is invented: a field that cannot be read is left
 * empty and marked uncertain so the review screen asks for it.
 */

export type Confidence = 'high' | 'low' | 'missing'

export interface ScannedItem {
  name: string
  amount: string
}

export interface ScannedExpense {
  docType: ScanDocType
  merchant: string
  total: string
  /** ISO code read from the document; '' when not found. May be a non-wallet code (GBP, CHF…). */
  currency: string
  date: string
  time: string
  items: ScannedItem[]
  vat: string
  method: 'card' | 'cash' | 'transfer' | ''
  receiptNo: string
  txRef: string
  confidence: Record<'merchant' | 'total' | 'currency' | 'date' | 'time', Confidence>
  /** Why the currency was chosen, shown to the user. */
  currencyEvidence: string
  /** Text with card numbers, CVV and similar masked. Safe to keep. */
  safeText: string
}

/* ---------- sensitive data ---------- */

/** Masks card numbers (keeps the last 4), CVV/CVC codes, IBAN middles and one-time codes. */
export function maskSensitive(text: string): string {
  return text
    .replace(/\b(?:\d[ -]?){12,18}(\d{4})\b/g, (_m, last) => `•••• ${last}`)
    // Groups of 3–4 digits in a row (OCR may drop a digit): 4111 1111 111 1234 → •••• 1234
    .replace(/\b\d{3,4}(?:[ -]\d{3,4}){2,4}[ -](\d{3,4})\b/g, (_m, last) => `•••• ${last}`)
    .replace(/\b(\d{4})[ *xX•]{4,}[ *xX•\d]*?(\d{4})\b/g, (_m, _a, last) => `•••• ${last}`)
    .replace(/\b(CVV2?|CVC2?|CVN)\s*[:\-]?\s*\d{3,4}\b/gi, '$1 •••')
    .replace(/\b([A-Z]{2}\d{2})[ ]?(?:\d{4}[ ]?){4,7}(\d{2,4})\b/g, (_m, cc, last) => `${cc} •••• ${last}`)
    .replace(/\b(HAS[ŁL]O|PASSWORD|PIN|KOD BLIK|BLIK CODE)\s*[:\-]?\s*\S+/gi, '$1 •••')
}

/* ---------- numbers ---------- */

interface Amount { v: Decimal; line: number; neg: boolean; cur: string }

const CURRENCY_TOKENS: [RegExp, string, string][] = [
  [/\bPLN\b/, 'PLN', 'код PLN'],
  [/\bZ[ŁL]\b|Z[ŁL]OTY|(?<=\d\s?)Z[ŁL]\b/, 'PLN', 'знак zł'],
  [/\bEUR\b|EURO\b/, 'EUR', 'код EUR'],
  [/€/, 'EUR', 'знак €'],
  [/\bUSD\b|US\$/, 'USD', 'код USD'],
  [/\bGBP\b|£/, 'GBP', 'фунт'],
  [/\bCHF\b/, 'CHF', 'код CHF'],
  [/\bCZK\b|\bKČ\b/, 'CZK', 'крона'],
  [/\bUAH\b|₴|\bГРН\b/, 'UAH', 'гривня'],
  [/\bSEK\b|\bNOK\b|\bDKK\b/, 'SEK', 'крона'],
  [/\$/, '$', 'знак $'],
]

function curOf(line: string): { code: string; why: string } | null {
  for (const [re, code, why] of CURRENCY_TOKENS) if (re.test(line)) return { code, why }
  return null
}

const NUM_RE = /([-−–]\s?)?(?<![\d.,])(\d{1,3}(?:[  .]\d{3})+|\d+)[,.](\d{2})(?![\d])/g

function amountsIn(line: string, idx: number): Amount[] {
  const out: Amount[] = []
  const cur = curOf(line)?.code ?? ''
  for (const m of line.matchAll(NUM_RE)) {
    const int = m[2].replace(/[  .]/g, '')
    if (int.length > 7) continue
    out.push({ v: D(`${int}.${m[3]}`), line: idx, neg: !!m[1], cur })
  }
  return out
}

/** Fixes letters OCR often reads instead of digits, only inside number-like tokens. */
function cleanLine(s: string): string {
  const map: Record<string, string> = { O: '0', o: '0', I: '1', l: '1', '|': '1', S: '5', B: '8' }
  return s
    .replace(/(?<![A-Za-zА-Яа-яІЇЄҐіїєґ])[\dOoIl|SB]*\d[\dOoIl|SB]*(?:[,.][\dOoIl|SB]+)?(?![A-Za-zА-Яа-яІЇЄҐіїєґ])/g, (t) => t.replace(/[OoIl|SB]/g, (c) => map[c]))
    .replace(/(\d)\s*([,.])\s*(\d{2})(?!\d)/g, '$1$2$3')
}

/* ---------- dates ---------- */

const MONTHS: Record<string, number> = {
  STY: 1, LUT: 2, MAR: 3, KWI: 4, MAJ: 5, CZE: 6, LIP: 7, SIE: 8, WRZ: 9, PAŹ: 10, PAZ: 10, LIS: 11, GRU: 12,
  JAN: 1, FEB: 2, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12,
  СІЧ: 1, ЛЮТ: 2, БЕР: 3, КВІ: 4, ТРА: 5, ЧЕР: 6, ЛИП: 7, СЕР: 8, ВЕР: 9, ЖОВ: 10, ЛИС: 11, ГРУ: 12,
}
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '')

export function findDate(text: string, now = new Date()): string {
  const U = text.toUpperCase()
  let m = U.match(/\b(20\d{2})[-./](\d{1,2})[-./](\d{1,2})\b/)
  if (m) return iso(+m[1], +m[2], +m[3])
  m = U.match(/\b(\d{1,2})[-./](\d{1,2})[-./](20\d{2})\b/)
  if (m) return iso(+m[3], +m[2], +m[1])
  m = U.match(/\b(\d{1,2})[-./](\d{1,2})[-./](\d{2})\b/)
  if (m) return iso(2000 + +m[3], +m[2], +m[1])
  m = U.match(/\b(\d{1,2})\s+([A-ZĄĆĘŁŃÓŚŹŻА-ЯІЇЄ]{3})[A-ZĄĆĘŁŃÓŚŹŻА-ЯІЇЄ.]*\s+(20\d{2})\b/)
  if (m && MONTHS[m[2]]) return iso(+m[3], MONTHS[m[2]], +m[1])
  m = U.match(/\b(\d{1,2})\s+([A-ZĄĆĘŁŃÓŚŹŻА-ЯІЇЄ]{3})[A-ZĄĆĘŁŃÓŚŹŻА-ЯІЇЄ.]*\b/)
  if (m && MONTHS[m[2]]) return iso(now.getFullYear(), MONTHS[m[2]], +m[1])
  return ''
}

const findTime = (text: string) => text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b(?!\s*(?:%|ZŁ|PLN|EUR|USD))/i)?.slice(1, 3).map((x) => x.padStart(2, '0')).join(':') ?? ''

/* ---------- merchant ---------- */

export const KNOWN_MERCHANTS = [
  'Biedronka', 'Lidl', 'Żabka', 'Zabka', 'Carrefour', 'Auchan', 'Kaufland', 'Netto', 'Aldi', 'Dino', 'Stokrotka', 'Lewiatan', 'Delikatesy Centrum', 'Polomarket', 'Intermarche', 'Spar', 'Freshmarket', 'Frisco',
  'Rossmann', 'Hebe', 'Super-Pharm', 'Apteka', 'DOZ', 'Douglas', 'Sephora',
  'Orlen', 'BP', 'Shell', 'Circle K', 'Lotos', 'Moya', 'Amic', 'Statoil',
  'Uber', 'Bolt', 'FreeNow', 'Jakdojade', 'PKP', 'Intercity', 'Koleje', 'ZTM', 'MPK', 'FlixBus', 'Ryanair', 'Wizz Air', 'LOT', 'Booking', 'Airbnb',
  "McDonald's", 'McDonalds', 'KFC', 'Burger King', 'Starbucks', 'Costa', 'Pizza Hut', 'Domino', 'Subway', 'Glovo', 'Wolt', 'Pyszne', 'Uber Eats',
  'Allegro', 'Amazon', 'AliExpress', 'Temu', 'Shein', 'Zalando', 'Vinted', 'OLX', 'Empik', 'Media Markt', 'MediaExpert', 'RTV Euro AGD', 'x-kom', 'IKEA', 'Pepco', 'Action', 'Jysk', 'Leroy Merlin', 'Castorama', 'OBI', 'Decathlon', 'Smyk',
  'H&M', 'Zara', 'Reserved', 'Sinsay', 'House', 'Cropp', 'Mohito', 'CCC', 'Deichmann', 'Primark', 'Bershka', 'Pull&Bear', 'Stradivarius', 'TK Maxx', 'New Yorker',
  'Netflix', 'Spotify', 'YouTube', 'Apple', 'Google', 'Disney', 'HBO', 'Max', 'Canal+', 'Player', 'iCloud', 'Microsoft', 'Adobe', 'ChatGPT', 'OpenAI', 'Claude', 'Anthropic',
  'Play', 'Orange', 'T-Mobile', 'Plus', 'Heyah', 'Tauron', 'PGE', 'Enea', 'Energa', 'PGNiG', 'Veolia', 'UPC', 'Vectra', 'Netia',
  'Cinema City', 'Multikino', 'Helios', 'Steam', 'PlayStation', 'Xbox', 'Ticketmaster', 'eBilet',
]

const NOISE = /PARAGON|FISKALN|NIP|REGON|KRS|SPRZEDAWCA|TEL[.:]|UL\.|ULICA|KASA|KASJER|NR\b|SUMA|RAZEM|PTU|VAT|DATA|GODZ|WWW|HTTP|@|PŁATNOŚĆ|PLATNOSC|KARTA|STATUS|SZCZEGÓŁY|SZCZEGOLY|TRANSAKCJ|HISTORIA|SALDO|DOSTĘPNE|DOSTEPNE|KONTO|PRZELEW|WYKONAN|ZAKSIĘG|ZAKSIEG|ODRZUC|DZIĘKUJ|DZIEKUJ|ZAMÓWIENI|ZAMOWIENI|POTWIERDZ|ORDER|THANK|RECEIPT|INVOICE|FAKTUR|^\d|^[^A-Za-zА-Яа-яĄĆĘŁŃÓŚŹŻąćęłńóśźż]*$/i

export function findMerchant(lines: string[], docType: ScanDocType): { name: string; conf: Confidence } {
  const all = lines.join('\n')
  for (const m of KNOWN_MERCHANTS) {
    const re = new RegExp(`(^|[^A-Za-zżźćńółęąś])${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s/g, '\\s?')}(?![A-Za-zżźćńółęąś])`, 'i')
    if (re.test(all)) return { name: m === 'Zabka' ? 'Żabka' : m === 'McDonalds' ? "McDonald's" : m, conf: 'high' }
  }
  // Bank apps: merchant usually sits on a line labelled like this.
  const labelled = all.match(/(?:ODBIORCA|NAZWA ODBIORCY|SPRZEDAWCA|MERCHANT|MIEJSCE|LOKALIZACJA|ПРОДАВЕЦЬ|ОТРИМУВАЧ)\s*[:\-]?\s*\n?\s*([^\n]{3,40})/i)
  if (labelled) return { name: tidy(labelled[1]), conf: 'low' }
  const candidates = (docType === 'receipt' ? lines.slice(0, 6) : lines).filter((l) => !NOISE.test(l) && /[A-Za-zА-Яа-яĄĆĘŁŃÓŚŹŻąćęłńóśźż]{3}/.test(l) && l.length <= 40)
  const pick = candidates.find((l) => !/\d{2}[,.]\d{2}/.test(l))
  return pick ? { name: tidy(pick), conf: 'low' } : { name: '', conf: 'missing' }
}
const tidy = (s: string) => s.replace(/["'«»]+/g, '').replace(/\s{2,}/g, ' ').replace(/\s*(SP\.?\s*Z\s*O\.?\s*O\.?|S\.?A\.?|SP\.?\s*J\.?)\s*$/i, '').trim().slice(0, 60)

/* ---------- main ---------- */

const TOTAL_LABEL = /\b(SUMA|RAZEM|DO ZAP[ŁL]ATY|ZAP[ŁL]ACONO|KWOTA|TOTAL|AMOUNT|DO ZAPŁATY|WARTO[ŚS][ĆC] ZAM[ÓO]WIENIA|ŁĄCZNIE|LACZNIE|DO ZAP|ВСЬОГО|СУМА|РАЗОМ)\b/i
const TOTAL_NOT = /PTU|VAT|PODATEK|RESZTA|GOT[ÓO]WKA\s+\d|SALDO|DOST[ĘE]PNE|LIMIT|RABAT|OSZCZ[ĘE]DZ/i

export function parseExpenseText(raw: string, docType: ScanDocType, now = new Date()): ScannedExpense {
  const safeText = maskSensitive(raw)
  const lines = safeText.split(/\r?\n/).map((l) => cleanLine(l.trim())).filter(Boolean)
  const upper = lines.map((l) => l.toUpperCase())
  const amounts = lines.flatMap((_l, i) => amountsIn(upper[i], i))

  // ---- total ----
  let total: Amount | undefined
  let totalConf: Confidence = 'missing'
  const labelled = amounts.filter((a) => TOTAL_LABEL.test(upper[a.line]) && !TOTAL_NOT.test(upper[a.line]))
  if (labelled.length) {
    // "SUMA PLN 45,90" — the biggest labelled amount is the total (subtotals are smaller).
    total = labelled.reduce((a, b) => (b.v.greaterThan(a.v) ? b : a))
    totalConf = 'high'
  } else if (docType !== 'receipt') {
    // Bank / shop screenshots: a negative amount, or one carrying a currency.
    const neg = amounts.filter((a) => a.neg && !TOTAL_NOT.test(upper[a.line]))
    const withCur = amounts.filter((a) => a.cur && !TOTAL_NOT.test(upper[a.line]))
    total = neg[0] ?? withCur[0]
    totalConf = total ? (neg.length === 1 || withCur.length === 1 ? 'high' : 'low') : 'missing'
  }
  if (!total) {
    const pool = amounts.filter((a) => !TOTAL_NOT.test(upper[a.line]))
    if (pool.length) {
      total = pool.reduce((a, b) => (b.v.greaterThan(a.v) ? b : a))
      totalConf = 'low'
    }
  }

  // ---- currency (from the document only) ----
  let currency = ''
  let currencyEvidence = ''
  let curConf: Confidence = 'missing'
  const near = total ? [total.line, total.line - 1, total.line + 1].map((i) => upper[i]).filter(Boolean) : []
  for (const l of near) {
    const c = curOf(l)
    if (c) { currency = c.code; currencyEvidence = `${c.why} біля суми`; curConf = 'high'; break }
  }
  if (!currency) {
    const counts = new Map<string, { n: number; why: string }>()
    for (const l of upper) { const c = curOf(l); if (c) counts.set(c.code, { n: (counts.get(c.code)?.n ?? 0) + 1, why: c.why }) }
    const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n)[0]
    if (top) { currency = top[0]; currencyEvidence = `${top[1].why} у документі`; curConf = counts.size === 1 ? 'high' : 'low' }
  }
  if (!currency && /PARAGON FISKALNY|\bPTU\b|\bNIP\b/.test(upper.join(' '))) {
    // A Polish fiscal receipt: PLN by law, but still ask the user to confirm.
    currency = 'PLN'; currencyEvidence = 'польський фіскальний чек (PTU, NIP)'; curConf = 'low'
  }
  if (currency === '$') {
    currency = 'USD'; currencyEvidence = 'знак $ (може бути не долар США)'; curConf = 'low'
  }

  // ---- items (receipts) ----
  const items: ScannedItem[] = []
  if (docType !== 'bank') {
    const firstTotalLine = labelled.length ? Math.min(...labelled.map((a) => a.line)) : lines.length
    for (let i = 0; i < firstTotalLine; i++) {
      const l = lines[i]
      if (NOISE.test(l) && !/^\D{3}/.test(l)) continue
      const m = l.match(/^(.*?[A-Za-zА-Яа-яĄĆĘŁŃÓŚŹŻąćęłńóśźż].*?)\s+(?:\d+(?:[,.]\d+)?\s*(?:SZT|KG|L|SZT\.)?\s*[x*×]\s*\d+[,.]\d{2}\s+)?(\d+[,.]\d{2})\s*[A-G]?$/i)
      if (!m) continue
      const name = m[1].replace(/\s+\d+(?:[,.]\d+)?\s*(?:SZT|KG)?\s*[x*×]?\s*$/i, '').trim()
      if (name.length < 2 || TOTAL_LABEL.test(name) || TOTAL_NOT.test(name) || /OPODATK|SPRZEDA[ŻZ]|RESZTA|KARTA|GOT[ÓO]WKA|P[ŁL]ATNO/i.test(name) || /^(NIP|DATA|GODZ|NR|KASA)/i.test(name)) continue
      items.push({ name: name.slice(0, 60), amount: toMoney(m[2].replace(',', '.')) })
    }
  }

  // ---- VAT, method, references ----
  const all = upper.join('\n')
  const vatM = all.match(/(?:SUMA\s+PTU|PTU\s+SUMA|RAZEM\s+PTU|VAT\s*(?:RAZEM|SUMA|TOTAL)?|PODATEK\s+VAT|TAX)\s*[:\-]?\s*(\d+[,.]\d{2})/)
  const method: ScannedExpense['method'] =
    /KART[AĄY]|CARD|VISA|MASTERCARD|MAESTRO|APPLE PAY|GOOGLE PAY|ZBLIŻENIOW|ZBLIZENIOW|PŁATNOŚĆ KART|PLATNOSC KART/.test(all) ? 'card'
      : /GOT[ÓO]WK|CASH/.test(all) ? 'cash'
        : /BLIK|PRZELEW|TRANSFER/.test(all) ? 'transfer' : ''
  const receiptNo = all.match(/(?:NR\s*PARAGONU|PARAGON\s*(?:NR|#)|NR\s*WYDRUKU|RECEIPT\s*(?:NO|#)|NR\s*DOK(?:UMENTU)?)\s*[:.#]?\s*([A-Z0-9\-/]{3,24})/)?.[1] ?? ''
  const txRef = all.match(/(?:ID\s*TRANSAKCJI|NR\s*TRANSAKCJI|NUMER\s*TRANSAKCJI|NR\s*REFERENCYJNY|REFERENCJ[AE]|REFERENCE|TRANSACTION\s*ID|AUTH(?:ORIZATION)?\s*CODE|KOD\s*AUTORYZACJI|NR\s*ZAM[ÓO]WIENIA|ORDER\s*(?:NO|NUMBER|#|ID))\s*[:.#]?\s*([A-Z0-9\-/]{4,32})/)?.[1] ?? ''

  const merchant = findMerchant(lines, docType)
  const date = findDate(safeText, now)
  const time = findTime(all)

  return {
    docType,
    merchant: merchant.name,
    total: total ? toMoney(total.v) : '',
    currency,
    date,
    time,
    items,
    vat: vatM ? toMoney(vatM[1].replace(',', '.')) : '',
    method,
    receiptNo,
    txRef,
    confidence: { merchant: merchant.conf, total: totalConf, currency: curConf, date: date ? 'high' : 'missing', time: time ? 'high' : 'missing' },
    currencyEvidence,
    safeText,
  }
}

/** Words whose boxes must be hidden on the stored picture: card numbers (all but the last 4 digits) and CVV codes. */
export function sensitiveWordIndexes(words: { text: string }[]): number[] {
  const out = new Set<number>()
  const digits = (s: string) => s.replace(/[^\d]/g, '')
  for (let i = 0; i < words.length; i++) {
    const d = digits(words[i].text)
    if (d.length >= 12 && d.length <= 19 && /^[\d\s-]+$/.test(words[i].text)) out.add(i)
    // Runs of 4-digit groups: 4111 1111 1111 1234 → hide the first three.
    if (/^\d{3,4}$/.test(words[i].text)) {
      let j = i
      while (j + 1 < words.length && /^\d{3,4}$/.test(words[j + 1].text)) j++
      if (j - i >= 2) { for (let k = i; k < j; k++) out.add(k); i = j }
    }
    if (/^(CVV2?|CVC2?|CVN)[:]?$/i.test(words[i].text) && i + 1 < words.length && /^\d{3,4}$/.test(words[i + 1].text)) out.add(i + 1)
  }
  return [...out]
}
