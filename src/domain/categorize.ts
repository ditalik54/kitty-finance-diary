import type { Category } from './types'

/** Category id → merchant names and item words that point to it. */
const RULES: [string, RegExp][] = [
  ['exp-fuel', /ORLEN|\bBP\b|SHELL|CIRCLE K|LOTOS|MOYA|AMIC|STATOIL|PALIWO|BENZYN|DIESEL|\bON\b|PB ?95|PB ?98|LPG|ADBLUE/i],
  ['exp-groceries', /BIEDRONKA|LIDL|[ŻZ]ABKA|CARREFOUR|AUCHAN|KAUFLAND|NETTO|ALDI|\bDINO\b|STOKROTKA|LEWIATAN|DELIKATESY|POLOMARKET|INTERMARCHE|SPAR|FRESHMARKET|FRISCO|MLEKO|CHLEB|BU[ŁL]K|SER\b|JAJ|MAS[ŁL]O|JOGURT|WARZYW|OWOC|BANAN|JAB[ŁL]K|POMIDOR|ZIEMNIAK|MI[ĘE]SO|KURCZ|SZYNK|WODA|SOK\b|MAKARON|RY[ŻZ]|CUKIER|M[ĄA]KA|KAWA|HERBAT/i],
  ['exp-restaurants-food', /MCDONALD|\bKFC\b|BURGER|STARBUCKS|COSTA|PIZZA|DOMINO|SUBWAY|GLOVO|WOLT|PYSZNE|UBER ?EATS|RESTAUR|BISTRO|KAWIARNI|CAFE|KEBAB|SUSHI|BAR\b|LUNCH|OBIAD/i],
  ['exp-transportation', /\bUBER\b(?! ?EATS)|BOLT|FREENOW|JAKDOJADE|\bPKP\b|INTERCITY|KOLEJE|\bZTM\b|\bMPK\b|FLIXBUS|BILET|TAXI|TAKS[ÓO]WK|PARKING|METRO|AUTOBUS/i],
  ['exp-travel', /RYANAIR|WIZZ|\bLOT\b|BOOKING|AIRBNB|HOTEL|HOSTEL|LOTNISK|AIRPORT|LINIE LOTNICZE/i],
  ['exp-car-maintenance', /WARSZTAT|MECHANIK|WULKANIZ|OPON|MYJNI|OLEJ SILNIK|SERWIS SAMOCH|CZ[ĘE][ŚS]CI SAMOCH|AUTO ?CZ[ĘE]|OC\/AC|UBEZPIECZENIE AUTA/i],
  ['exp-health-personal-care', /ROSSMANN|HEBE|SUPER-?PHARM|APTEKA|\bDOZ\b|DOUGLAS|SEPHORA|LEK\b|LEKI|TABLETK|WITAMIN|SZAMPON|KREM|PASTA DO Z|MYD[ŁL]O|DEZODOR|KOSMETY|FRYZJER|MANICURE|LEKARZ|DENTYST|PRZYCHODNI|MEDICOVER|LUX ?MED/i],
  ['exp-subscriptions', /NETFLIX|SPOTIFY|YOUTUBE|DISNEY|\bHBO\b|\bMAX\b|CANAL\+|PLAYER\.PL|ICLOUD|MICROSOFT|ADOBE|CHATGPT|OPENAI|CLAUDE|ANTHROPIC|APPLE\.COM|GOOGLE ?(ONE|PLAY)|SUBSKRYP|ABONAMENT|PREMIUM/i],
  ['exp-bills', /\bPLAY\b|ORANGE|T-?MOBILE|\bPLUS\b|HEYAH|TAURON|\bPGE\b|ENEA|ENERGA|PGNIG|VEOLIA|\bUPC\b|VECTRA|NETIA|PR[ĄA]D|GAZ\b|INTERNET|TELEFON|RACHUN|OP[ŁL]ATA/i],
  ['exp-housing', /CZYNSZ|NAJEM|WYNAJEM|SPÓŁDZIELNI|SPOLDZIELNI|WSPÓLNOT|WSPOLNOT|IKEA|LEROY|CASTORAMA|\bOBI\b|JYSK/i],
  ['exp-entertainment', /CINEMA|MULTIKINO|HELIOS|KINO|STEAM|PLAYSTATION|XBOX|TICKETMASTER|EBILET|TEATR|KONCERT|MUZEUM|BASEN|SI[ŁL]OWNI|FITNESS/i],
  ['exp-clothing', /H&M|\bZARA\b|RESERVED|SINSAY|\bHOUSE\b|CROPP|MOHITO|\bCCC\b|DEICHMANN|PRIMARK|BERSHKA|PULL&BEAR|STRADIVARIUS|TK ?MAXX|NEW YORKER|ZALANDO|VINTED|SHEIN|KOSZUL|SPODNI|SUKIENK|BUTY|KURTK|BLUZK|T-?SHIRT|SKARPET/i],
  ['exp-shopping', /ALLEGRO|AMAZON|ALIEXPRESS|TEMU|\bOLX\b|EMPIK|MEDIA ?MARKT|MEDIA ?EXPERT|RTV ?EURO|X-KOM|PEPCO|ACTION|DECATHLON|SMYK/i],
  ['exp-gifts', /PREZENT|KWIACIARNI|KWIATY|GIFT/i],
]

/** Suggests a category for a merchant + text; falls back to the "Other" category. */
export function suggestCategory(text: string, categories: Category[]): string {
  const exp = categories.filter((c) => c.type === 'expense')
  for (const [id, re] of RULES) if (re.test(text) && exp.some((c) => c.id === id)) return id
  return exp.find((c) => c.isFallback)?.id ?? exp[0]?.id ?? ''
}

/** Item-level suggestion: the item's own words first, then the merchant's category. */
export function suggestItemCategory(item: string, merchantCat: string, categories: Category[]): string {
  const exp = categories.filter((c) => c.type === 'expense')
  for (const [id, re] of RULES) if (re.test(item) && exp.some((c) => c.id === id)) return id
  return merchantCat
}
