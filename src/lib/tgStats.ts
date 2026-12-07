// Plain-text finance report for Telegram. Pure function: no Deno or network calls, so the app's tests can check it.

export type Cur = 'PLN' | 'EUR' | 'USD'
export interface DebtLine { person: string; currency: Cur; amount: string }
export interface Summary {
  balances: Record<Cur, string>
  iOwe: DebtLine[]
  owedToMe: DebtLine[]
  /** The app's own rates, used only if the NBP table cannot be fetched. */
  rates: { EUR: number; USD: number; date: string }
}
export interface Rates { EUR: number; USD: number; date: string; fromApp?: boolean }

const SYMBOL: Record<Cur, string> = { PLN: 'zł', EUR: '€', USD: '$' }

/** Rounds in whole grosze, so 0.1 + 0.2 style errors never show. */
const cents = (v: string | number) => {
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

export function money(c: number): string {
  const neg = c < 0
  const abs = Math.abs(c)
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${neg ? '-' : ''}${whole}.${String(abs % 100).padStart(2, '0')}`
}

const toPlnCents = (amountCents: number, cur: Cur, r: Rates) => (cur === 'PLN' ? amountCents : Math.round(amountCents * (cur === 'EUR' ? r.EUR : r.USD)))

function parts(d: Date, tz: string) {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('uk-UA', { timeZone: tz, ...o }).format(d)
  return { date: f({ day: '2-digit', month: '2-digit', year: 'numeric' }), time: f({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) }
}

/** Builds the MY FINANCE message. TOTAL is in PLN: each currency is converted at the given rates, never added as is. */
export function buildStatsText(s: Summary, rates: Rates, now: Date, syncedAt: Date | null, tz = 'Europe/Warsaw'): string {
  const bal = (c: Cur) => cents(s.balances?.[c] ?? 0)
  const total = (['PLN', 'EUR', 'USD'] as Cur[]).reduce((a, c) => a + toPlnCents(bal(c), c, rates), 0)
  const debtLines = (list: DebtLine[]) =>
    list.length ? list.map((d) => `${d.person} — ${money(cents(d.amount))} ${SYMBOL[d.currency] ?? d.currency}`) : ['немає']
  const sumPln = (list: DebtLine[]) => list.reduce((a, d) => a + toPlnCents(cents(d.amount), d.currency, rates), 0)
  const n = parts(now, tz)
  const synced = syncedAt ? parts(syncedAt, tz) : null
  const rateDate = rates.date ? rates.date.split('-').reverse().join('.') : 'невідомо'
  return [
    'MY FINANCE',
    'АКТУАЛЬНІ ДАНІ',
    `Дата: ${n.date}`,
    `Час: ${n.time}`,
    'БАЛАНС:',
    `PLN: ${money(bal('PLN'))} zł`,
    `EUR: ${money(bal('EUR'))} €`,
    `USD: ${money(bal('USD'))} $`,
    `TOTAL: ${money(total)} zł`,
    `Курси ${rates.fromApp ? 'із застосунку' : 'NBP'} від ${rateDate}: EUR ${rates.EUR.toFixed(4)}, USD ${rates.USD.toFixed(4)}`,
    '',
    'БОРГИ:',
    'Я ВИНЕН:',
    ...debtLines(s.iOwe ?? []),
    'МЕНІ ВИННІ:',
    ...debtLines(s.owedToMe ?? []),
    'ЗАГАЛЬНА ІНФОРМАЦІЯ:',
    `Загальна сума моїх боргів: ${money(sumPln(s.iOwe ?? []))} zł`,
    `Загальна сума боргів переді мною: ${money(sumPln(s.owedToMe ?? []))} zł`,
    `Остання синхронізація: ${synced ? `${synced.date} ${synced.time}` : 'ще не було'}`,
  ].join('\n')
}
