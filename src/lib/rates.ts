import { parseAmount, toRate } from './money'

/**
 * Official mid-market rates from the National Bank of Poland (NBP), table A.
 * Free, no key, CORS-enabled. Published once per working day (around 12:00 Warsaw time).
 * Only a plain GET is sent: no personal or financial data leaves the device.
 */
export interface LiveRates { USD: string; EUR: string; date: string }

const URL_A = 'https://api.nbp.pl/api/exchangerates/tables/a/?format=json'

export async function fetchNbpRates(signal?: AbortSignal): Promise<LiveRates> {
  const res = await fetch(URL_A, { headers: { Accept: 'application/json' }, cache: 'no-store', signal })
  if (!res.ok) throw new Error(`НБП відповів помилкою ${res.status}`)
  const data = (await res.json()) as { effectiveDate?: string; rates?: { code?: string; mid?: number }[] }[]
  const table = Array.isArray(data) ? data[0] : undefined
  const pick = (code: string) => {
    const r = table?.rates?.find((x) => x.code === code)
    const v = r && parseAmount(String(r.mid))
    if (!v || v.lessThanOrEqualTo(0)) throw new Error(`НБП не повернув курс ${code}`)
    return toRate(v)
  }
  if (!table?.effectiveDate) throw new Error('Неочікувана відповідь НБП')
  return { USD: pick('USD'), EUR: pick('EUR'), date: table.effectiveDate }
}
