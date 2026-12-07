import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, Camera, Check, CopyCheck, CreditCard, FileText, Globe, ImagePlus, Loader2, Plus, ReceiptText, ScanLine, Split, Trash2, X } from 'lucide-react'
import { Button, Field, IconButton, Modal, cx, useFmt } from '../../components/ui'
import { FormError, useSubmit } from '../common'
import { useStore } from '../../state/store'
import { useUi } from '../../state/ui'
import { parseAmount, sum, toMoney, toRate } from '../../lib/money'
import { isValidISO, today } from '../../lib/dates'
import { docThumbnail, fileHash } from '../../lib/image'
import { recognizeImage } from '../../lib/ocr'
import { parseExpenseText, sensitiveWordIndexes, type ScannedExpense } from '../../domain/expenseScan'
import { suggestCategory, suggestItemCategory } from '../../domain/categorize'
import { findDuplicates, pairKey, type DupCandidate } from '../../domain/duplicates'
import { computeBalances } from '../../domain/ledger'
import { CURRENCIES, type Currency, type IncomeExpenseTx, type PaymentMethod, type ScanDocType } from '../../domain/types'

const DOC_TYPES: { type: ScanDocType; title: string; text: string; icon: typeof ReceiptText }[] = [
  { type: 'receipt', title: 'Сканувати чек', text: 'Паперовий чек з магазину чи кафе', icon: ReceiptText },
  { type: 'bank', title: 'Скріншот з банку', text: 'Оплата карткою в банківському застосунку', icon: CreditCard },
  { type: 'online', title: 'Онлайн-покупка', text: 'Підтвердження замовлення чи оплати', icon: Globe },
]
const ACCEPT = 'image/jpeg,image/png,image/webp'
const MAX_BYTES = 15 * 1024 * 1024
const STAGES = ['Завантаження', 'Обробка зображення', 'Розпізнавання тексту', 'Перевірка на дублікати'] as const

type Step = 'pick' | 'preview' | 'working' | 'review' | 'saved'
interface Part { key: number; name: string; amount: string; categoryId: string }
let partKey = 1

const isWallet = (c: string): c is Currency => (CURRENCIES as readonly string[]).includes(c)

function Badge({ tone, children }: { tone: 'ok' | 'warn' | 'miss'; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold',
      tone === 'ok' ? 'bg-[#e4f1e8] text-[#3d7353] dark:bg-[#21352a] dark:text-[#9fd3b3]' : tone === 'warn' ? 'bg-[#fbe9d7] text-[#8a4f17] dark:bg-[#4a3420] dark:text-[#f3c48f]' : 'bg-blush-soft text-rose')}>
      {children}
    </span>
  )
}

const confBadge = (c: 'high' | 'low' | 'missing') =>
  c === 'high' ? <Badge tone="ok"><Check size={11} />розпізнано</Badge> : c === 'low' ? <Badge tone="warn">перевірте</Badge> : <Badge tone="miss">не знайдено</Badge>

export function ScanExpense({ docType: initialType, onClose }: { docType?: ScanDocType; onClose(): void }) {
  const data = useStore((s) => s.data)
  const { open, toast } = useUi()
  const f = useFmt()
  const fileInput = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('pick')
  const [docType, setDocType] = useState<ScanDocType>(initialType ?? 'receipt')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [stage, setStage] = useState(0)
  const [progress, setProgress] = useState(0)
  const [failure, setFailure] = useState('')
  const [scan, setScan] = useState<ScannedExpense | null>(null)
  const [meta, setMeta] = useState<{ hash: string; thumb: string } | null>(null)
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())

  // Editable review fields.
  const [merchant, setMerchant] = useState('')
  const [amount, setAmount] = useState('')
  const [docCur, setDocCur] = useState('')
  const [date, setDate] = useState(today())
  const [time, setTime] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('card')
  const [charged, setCharged] = useState({ on: false, amount: '', currency: 'PLN' as Currency })
  const [split, setSplit] = useState(false)
  const [parts, setParts] = useState<Part[]>([])
  const [dupDecision, setDupDecision] = useState<'undecided' | 'new'>('undecided')
  const [showDupDetails, setShowDupDetails] = useState(false)
  const [touched, setTouched] = useState(false)
  const { saving, error, run } = useSubmit()

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const pickFile = (type: ScanDocType) => { setDocType(type); fileInput.current?.click() }

  const onFile = (fl: File | undefined) => {
    if (!fl) return
    if (!/^image\/(jpeg|png|webp)$/.test(fl.type) && !/\.(jpe?g|png|webp)$/i.test(fl.name)) return toast('Підходять лише фото JPG, PNG або WEBP.', 'error')
    if (fl.size > MAX_BYTES) return toast('Файл завеликий (більше 15 МБ). Зробіть знімок ще раз.', 'error')
    if (preview) URL.revokeObjectURL(preview)
    setFile(fl)
    setPreview(URL.createObjectURL(fl))
    setFailure('')
    setStep('preview')
  }

  const process = async () => {
    if (!file) return
    setStep('working'); setStage(0); setProgress(0.03); setFailure('')
    try {
      const hash = await fileHash(file)
      setStage(1)
      const ocr = await recognizeImage(file, (p) => { setProgress(p); if (p >= 0.3) setStage(2) })
      const r = parseExpenseText(ocr.text, docType)
      setStage(3)
      const masks = sensitiveWordIndexes(ocr.words).map((i) => ocr.words[i])
      const [thumb, dis] = await Promise.all([docThumbnail(file, 900, masks), useStore.getState().dismissedDuplicates()])
      setDismissed(dis)
      setMeta({ hash, thumb })
      setScan(r)
      if (!r.total && !r.merchant) {
        setFailure('Не вдалося прочитати суму. Можливо, фото розмите, обрізане чи темне. Спробуйте інше фото або заповніть поля вручну.')
      }
      // Fill the review form with what was found (nothing invented).
      const cat = suggestCategory(`${r.merchant}\n${r.items.map((i) => i.name).join('\n')}`, data.categories)
      setMerchant(r.merchant)
      setAmount(r.total)
      setDocCur(r.currency)
      setDate(r.date || today()) // not found: today, still marked "не знайдено" so the user checks it
      setTime(r.time)
      setCategoryId(cat)
      setMethod(r.method || (docType === 'bank' ? 'card' : 'other'))
      setCharged({ on: !!r.currency && !isWallet(r.currency), amount: '', currency: 'PLN' })
      setParts(r.items.map((it) => ({ key: partKey++, name: it.name, amount: it.amount, categoryId: suggestItemCategory(it.name, cat, data.categories) })))
      setSplit(false)
      setDupDecision('undecided')
      setStep('review')
    } catch {
      setFailure('Розпізнавання зараз недоступне (потрібен інтернет під час першого запуску). Можна заповнити витрату вручну.')
      setStep('preview')
    }
  }

  // ---- derived values ----
  const docAmount = parseAmount(amount)
  const walletCur: Currency | null = charged.on ? charged.currency : isWallet(docCur) ? docCur : null
  const walletAmount = charged.on ? parseAmount(charged.amount) : docAmount
  const balances = useMemo(() => computeBalances(data), [data])
  const partsTotal = sum(parts.map((p) => parseAmount(p.amount) ?? 0))
  const splitMismatch = split && docAmount ? !partsTotal.equals(docAmount) : false
  const itemsMismatch = !split && parts.length > 0 && docAmount ? !partsTotal.equals(docAmount) : false

  const dups: DupCandidate[] = useMemo(() => {
    if (step !== 'review' || !meta) return []
    return findDuplicates(
      { amount: walletAmount ? toMoney(walletAmount) : '', currency: walletCur ?? '', merchant, date, time, receiptNo: scan?.receiptNo ?? '', txRef: scan?.txRef ?? '', method, docHash: meta.hash },
      data.transactions,
      dismissed,
    ).filter((d) => d.level !== 'low')
  }, [step, meta, walletAmount, walletCur, merchant, date, time, scan, method, data.transactions, dismissed])
  const topDup = dups[0]
  const blockedByDup = topDup?.level === 'high' && dupDecision === 'undecided'

  const errors = {
    amount: docAmount && docAmount.greaterThan(0) ? null : 'Вкажіть суму',
    currency: docCur ? null : 'Оберіть валюту з документа',
    charged: !charged.on ? null : walletAmount && walletAmount.greaterThan(0) ? null : 'Вкажіть, скільки списали з гаманця',
    wallet: walletCur ? null : `Гаманця ${docCur} немає: вкажіть, скільки списали в PLN, USD чи EUR`,
    date: isValidISO(date) ? null : 'Оберіть дату',
    time: !time || /^\d{2}:\d{2}$/.test(time) ? null : 'Час у форматі ГГ:ХХ',
    category: split || categoryId ? null : 'Оберіть категорію',
    split: splitMismatch ? `Сума позицій ${partsTotal.toFixed(2)} не дорівнює сумі чека ${docAmount!.toFixed(2)}` : null,
  }

  const corrections = () => {
    if (!scan) return []
    const c: string[] = []
    if (merchant !== scan.merchant) c.push('merchant')
    if ((docAmount ? toMoney(docAmount) : '') !== scan.total) c.push('total')
    if (docCur !== scan.currency) c.push('currency')
    if (date !== scan.date) c.push('date')
    if (time !== scan.time) c.push('time')
    if (charged.on) c.push('charged_currency')
    if (split) c.push('split')
    return c
  }

  const save = () =>
    run(async () => {
      setTouched(true)
      const firstErr = Object.values(errors).find(Boolean)
      if (firstErr) throw new Error(firstErr)
      if (blockedByDup) throw new Error('Спершу вирішіть, чи це та сама покупка.')
      const wc = walletCur!, wa = walletAmount!
      if (wa.greaterThan(balances[wc])) throw new Error(`У гаманці ${wc} лише ${f.money(balances[wc], wc)}. Додайте кошти або змініть гаманець.`)
      const groupId = crypto.randomUUID()
      const docId = crypto.randomUUID()
      const rateToPln = wc === 'PLN' ? '1' : toRate(data.settings.rates[wc])
      const chargedNote = charged.on ? `Оплачено ${toMoney(docAmount!)} ${docCur}, списано ${toMoney(wa)} ${wc} (курс ${toRate(wa.dividedBy(docAmount!))})` : ''
      const base = {
        kind: 'expense' as const, currency: wc, rateToPln, method, date, createdAt: Date.now(), updatedAt: Date.now(),
        note: merchant.trim() || 'Скановано',
      }
      const scanMeta = {
        docType, docId, docHash: meta!.hash, merchant: merchant.trim(), time, receiptNo: scan?.receiptNo ?? '', txRef: scan?.txRef ?? '', vat: scan?.vat ?? '',
        total: toMoney(docAmount!), groupId, ocrText: scan?.safeText.slice(0, 4000) ?? '', corrections: corrections(),
        duplicateCheck: { level: topDup?.level ?? 'none', against: dups.map((d) => d.tx.id), decision: 'new' as const },
      }
      let records: IncomeExpenseTx[]
      if (split && parts.length > 1) {
        // Parts are in the document currency; when the bank charged another one, share it out proportionally.
        let left = wa
        records = parts.map((p, i) => {
          const part = parseAmount(p.amount)!
          const share = i === parts.length - 1 ? left : charged.on ? wa.times(part).dividedBy(docAmount!).toDecimalPlaces(2) : part
          left = left.minus(share)
          return { ...base, id: crypto.randomUUID(), amount: toMoney(share), categoryId: p.categoryId, details: [p.name, chargedNote].filter(Boolean).join(' · '), scan: scanMeta, createdAt: base.createdAt + i }
        })
      } else {
        const itemsText = parts.length ? parts.map((p) => `${p.name} ${p.amount}`).join('; ').slice(0, 400) : ''
        records = [{ ...base, id: crypto.randomUUID(), amount: toMoney(wa), categoryId, details: [chargedNote, itemsText].filter(Boolean).join(' · '), scan: scanMeta }]
      }
      await useStore.getState().saveScanned(records, { id: docId, dataUrl: meta!.thumb })
      // Remember "different purchase" answers so the same pair is not flagged again.
      if (dupDecision === 'new') for (const d of dups) await useStore.getState().dismissDuplicate(pairKey(meta!.hash, d.tx.scan?.groupId || d.tx.id))
      setStep('saved')
      toast(`Витрату збережено: ${f.money(wa, wc)}`)
    })

  const markSame = async (d: DupCandidate) => {
    // Nothing is added. The document is linked to the existing purchase so it is recognised next time.
    if (d.tx.scan && meta) {
      const group = data.transactions.filter((t): t is IncomeExpenseTx => t.kind === 'expense' && (t.scan?.groupId ?? t.id) === (d.tx.scan?.groupId ?? d.tx.id))
      const linked = [...new Set([...(d.tx.scan.linkedHashes ?? []), meta.hash])]
      const extra = { txRef: d.tx.scan.txRef || scan?.txRef || '', receiptNo: d.tx.scan.receiptNo || scan?.receiptNo || '' }
      try {
        await useStore.getState().saveScanned(group.map((t) => ({ ...t, scan: { ...t.scan!, ...extra, linkedHashes: linked } })))
      } catch { /* linking is a nicety; never block */ }
    }
    toast('Не додано: ця покупка вже є в історії', 'info')
    onClose()
  }

  const title = step === 'review' ? 'Перевірте витрату' : step === 'saved' ? 'Збережено' : 'Сканувати витрату'
  const exp = data.categories.filter((c) => c.type === 'expense').sort((a, b) => a.createdAt - b.createdAt)

  return (
    <Modal
      wide
      title={title}
      onClose={onClose}
      footer={
        step === 'review' ? (
          <>
            <Button variant="ghost" onClick={onClose}>Скасувати</Button>
            <Button variant="primary" icon={<Check size={16} />} onClick={save} disabled={saving || blockedByDup}>{saving ? 'Збереження…' : 'Підтвердити й зберегти'}</Button>
          </>
        ) : step === 'preview' ? (
          <>
            <Button variant="ghost" onClick={() => setStep('pick')}>Назад</Button>
            <Button variant="primary" icon={<ScanLine size={16} />} onClick={() => void process()}>Розпізнати</Button>
          </>
        ) : step === 'saved' ? (
          <>
            <Button variant="soft" icon={<Camera size={16} />} onClick={() => { setStep('pick'); setFile(null) }}>Сканувати ще</Button>
            <Button variant="primary" onClick={onClose}>Готово</Button>
          </>
        ) : undefined
      }
    >
      <input ref={fileInput} type="file" accept={ACCEPT} hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />

      {step === 'pick' && (
        <div className="grid gap-4 pb-2">
          <div className="flex items-center gap-4 rounded-3xl bg-blush-soft px-5 py-4">
            <span className="relative grid place-items-center w-14 h-14 rounded-2xl bg-surface text-rose flex-none shadow-soft">
              <ReceiptText size={26} strokeWidth={1.6} />
              <Camera size={16} className="absolute -bottom-1 -right-1 bg-surface rounded-full p-0.5 text-rose" />
            </span>
            <p className="text-[14px] text-muted">Сфотографуйте чек або завантажте скріншот. Текст читається прямо на телефоні, фото нікуди не надсилається. Перед збереженням ви все перевірите.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {DOC_TYPES.map((d) => (
              <button key={d.type} type="button" onClick={() => pickFile(d.type)} className="group flex sm:flex-col items-center sm:items-start gap-3 rounded-3xl border border-line bg-surface hover:border-rose hover:bg-blush-soft/50 px-4 py-4 text-left transition-colors">
                <span className="grid place-items-center w-11 h-11 rounded-2xl bg-blush text-rose flex-none"><d.icon size={21} strokeWidth={1.8} /></span>
                <span className="min-w-0">
                  <span className="block font-semibold text-[15px]">{d.title}</span>
                  <span className="block text-[12.5px] text-muted">{d.text}</span>
                </span>
              </button>
            ))}
          </div>
          <button type="button" className="justify-self-center text-[13.5px] font-semibold text-rose min-h-10 px-3" onClick={() => { onClose(); open({ kind: 'incomeExpense', mode: 'expense' }) }}>
            Ввести витрату вручну
          </button>
        </div>
      )}

      {step === 'preview' && (
        <div className="grid gap-4 pb-2">
          <div className="rounded-3xl bg-surface-2 border border-line p-2 grid place-items-center">
            <img src={preview} alt="Попередній перегляд документа" className="max-h-[48dvh] w-auto rounded-2xl object-contain" />
          </div>
          <p className="text-[13px] text-muted text-center">{DOC_TYPES.find((d) => d.type === docType)?.title}. Добре видно суму й дату? Тоді натисніть «Розпізнати».</p>
          {failure && <p className="rounded-2xl bg-[#fbe9d7] text-[#8a4f17] dark:bg-[#4a3420] dark:text-[#f3c48f] px-4 py-3 text-[13.5px]">{failure}</p>}
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="soft" icon={<ImagePlus size={15} />} onClick={() => fileInput.current?.click()}>Інше фото</Button>
            {failure && <Button size="sm" variant="outline" onClick={() => { onClose(); open({ kind: 'incomeExpense', mode: 'expense' }) }}>Ввести вручну</Button>}
          </div>
        </div>
      )}

      {step === 'working' && (
        <div className="grid gap-5 py-4">
          <ol className="grid gap-2.5">
            {STAGES.map((s, i) => (
              <li key={s} className={cx('flex items-center gap-3 text-[14.5px]', i < stage ? 'text-pos' : i === stage ? 'text-ink font-semibold' : 'text-faint')}>
                <span className="grid place-items-center w-6 h-6">{i < stage ? <Check size={17} /> : i === stage ? <Loader2 size={17} className="animate-spin text-rose" /> : <span className="w-2 h-2 rounded-full bg-current" />}</span>
                {s}
              </li>
            ))}
          </ol>
          <div className="h-2.5 rounded-full bg-blush-soft overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-rose rounded-full transition-[width] duration-300" style={{ width: `${Math.max(5, progress * 100)}%` }} />
          </div>
          <p className="text-[12.5px] text-faint text-center">Перший раз завантажується близько 6 МБ, далі працює й без інтернету.</p>
        </div>
      )}

      {step === 'review' && scan && (
        <form className="grid gap-4 pb-1" onSubmit={(e) => { e.preventDefault(); void save() }}>
          {failure && <p className="rounded-2xl bg-[#fbe9d7] text-[#8a4f17] dark:bg-[#4a3420] dark:text-[#f3c48f] px-4 py-3 text-[13.5px]">{failure}</p>}

          {topDup && dupDecision === 'undecided' && (
            <DuplicatePanel
              dup={topDup}
              newAmount={walletAmount ? toMoney(walletAmount) : ''}
              newCur={walletCur ?? docCur}
              newMerchant={merchant}
              newDate={date}
              newTime={time}
              details={showDupDetails}
              onDetails={() => setShowDupDetails(!showDupDetails)}
              onSame={() => void markSame(topDup)}
              onNew={() => setDupDecision('new')}
            />
          )}
          {topDup && dupDecision === 'new' && <p className="text-[13px] text-muted flex items-center gap-2"><CopyCheck size={15} className="text-pos" />Позначено як окрему покупку. Попередження для цієї пари більше не з'являтиметься.</p>}

          <div className="grid sm:grid-cols-[150px_1fr] gap-4 items-start">
            <img src={meta?.thumb || preview} alt="Документ" className="justify-self-center w-auto max-h-36 sm:w-full sm:max-h-none object-contain rounded-2xl border border-line bg-surface-2" />
            <div className="grid gap-4">
              <Field label="Продавець / магазин" hint={confBadge(scan.confidence.merchant)}>
                {(fid) => <input id={fid} className="field" value={merchant} maxLength={60} placeholder="напр. Biedronka" onChange={(e) => setMerchant(e.target.value)} />}
              </Field>
              <div className="grid grid-cols-[1fr_auto] gap-3 items-start">
                <Field label="Сума" error={touched ? errors.amount : null} hint={confBadge(scan.confidence.total)}>
                  {(fid) => <input id={fid} className="field num text-[20px] font-semibold" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
                </Field>
                <Field label="Валюта" error={touched ? errors.currency : null} hint={scan.currencyEvidence ? <span title={scan.currencyEvidence}>{confBadge(scan.confidence.currency)}</span> : confBadge('missing')}>
                  {(fid) => (
                    <select id={fid} className="field !w-[112px]" value={docCur} onChange={(e) => { setDocCur(e.target.value); setCharged((c) => ({ ...c, on: !!e.target.value && !isWallet(e.target.value) })) }}>
                      <option value="">Оберіть…</option>
                      {['PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK', 'UAH', 'SEK'].map((c) => <option key={c} value={c}>{c}</option>)}
                      {docCur && !['PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK', 'UAH', 'SEK'].includes(docCur) && <option value={docCur}>{docCur}</option>}
                    </select>
                  )}
                </Field>
              </div>
              {scan.currencyEvidence && <p className="-mt-2 text-[12.5px] text-faint">Валюту визначено так: {scan.currencyEvidence}.</p>}
              {!scan.currency && <p className="-mt-2 text-[12.5px] text-[#a3324f]">Валюту на документі не знайдено. Оберіть її самі, автоматично PLN не підставляється.</p>}
            </div>
          </div>

          <div className="rounded-3xl bg-surface-2 border border-line p-4 grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[14px]">
                Буде списано з гаманця{' '}
                <b className="text-rose">{walletCur ?? '—'}</b>
                {walletCur && walletAmount ? <span className="num text-muted"> · {f.money(walletAmount, walletCur)}</span> : null}
              </span>
              <label className="flex items-center gap-2 text-[13px] font-semibold text-muted">
                <input type="checkbox" className="accent-[var(--rose)] w-4 h-4" checked={charged.on} onChange={(e) => setCharged((c) => ({ ...c, on: e.target.checked }))} disabled={!!docCur && !isWallet(docCur)} />
                Банк списав в іншій валюті
              </label>
            </div>
            {docCur && !isWallet(docCur) && <p className="text-[13px] text-[#8a4f17] dark:text-[#f3c48f] flex gap-2"><AlertTriangle size={16} className="flex-none mt-0.5" />Гаманця {docCur} немає. Вкажіть, скільки фактично списали з гаманця PLN, USD чи EUR.</p>}
            {charged.on && (
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <Field label="Списано з гаманця" error={touched ? errors.charged : null} hint={walletAmount && docAmount ? `Курс: 1 ${docCur} = ${toRate(walletAmount.dividedBy(docAmount))} ${charged.currency}` : 'Сума з банківської виписки'}>
                  {(fid) => <input id={fid} className="field num" inputMode="decimal" value={charged.amount} onChange={(e) => setCharged((c) => ({ ...c, amount: e.target.value }))} />}
                </Field>
                <Field label="Гаманець">
                  {(fid) => (
                    <select id={fid} className="field !w-[96px]" value={charged.currency} onChange={(e) => setCharged((c) => ({ ...c, currency: e.target.value as Currency }))}>
                      {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  )}
                </Field>
              </div>
            )}
            {charged.on && <p className="text-[12.5px] text-faint">Окремий запис обміну не створюється: витрата спишеться з обраного гаманця.</p>}
          </div>

          <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
            <Field label="Дата" error={touched ? errors.date : null} hint={confBadge(scan.confidence.date)}>
              {(fid) => <input id={fid} type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} />}
            </Field>
            <Field label="Час" error={touched ? errors.time : null} hint={confBadge(scan.confidence.time)}>
              {(fid) => <input id={fid} type="time" className="field" value={time} onChange={(e) => setTime(e.target.value)} />}
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {!split && (
              <Field label="Категорія" error={touched ? errors.category : null} hint="Запропоновано за магазином і товарами">
                {(fid) => (
                  <select id={fid} className="field" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    <option value="">Оберіть…</option>
                    {exp.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
              </Field>
            )}
            <Field label="Спосіб оплати">
              {(fid) => (
                <select id={fid} className="field" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  <option value="card">Картка</option><option value="cash">Готівка</option><option value="transfer">Переказ / BLIK</option><option value="other">Інше</option>
                </select>
              )}
            </Field>
          </div>

          {(scan.vat || scan.receiptNo || scan.txRef) && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px] rounded-2xl bg-surface-2 px-4 py-3">
              {scan.vat && <><dt className="text-muted">ПДВ (VAT/PTU)</dt><dd className="num">{scan.vat} {docCur}</dd></>}
              {scan.receiptNo && <><dt className="text-muted">Номер чека</dt><dd className="num">{scan.receiptNo}</dd></>}
              {scan.txRef && <><dt className="text-muted">ID транзакції</dt><dd className="num break-all">{scan.txRef}</dd></>}
            </dl>
          )}

          {(parts.length > 0 || split) && (
            <div className="grid gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[15px]">Товари з чека ({parts.length})</span>
                <Button size="sm" variant={split ? 'primary' : 'soft'} icon={<Split size={14} />} onClick={() => setSplit(!split)}>{split ? 'Розділено за категоріями' : 'Розділити за категоріями'}</Button>
              </div>
              <ul className="grid gap-2">
                {parts.map((p) => (
                  <li key={p.key} className="grid grid-cols-[1fr_88px_auto] sm:grid-cols-[1fr_150px_96px_auto] gap-2 items-center">
                    <input aria-label="Назва товару" className="field !min-h-10 !py-1.5 text-[13.5px]" value={p.name} onChange={(e) => setParts((ps) => ps.map((x) => (x.key === p.key ? { ...x, name: e.target.value } : x)))} />
                    {split && (
                      <select aria-label="Категорія товару" className="field !min-h-10 !py-1.5 text-[13px] col-span-3 sm:col-span-1 order-last sm:order-none" value={p.categoryId} onChange={(e) => setParts((ps) => ps.map((x) => (x.key === p.key ? { ...x, categoryId: e.target.value } : x)))}>
                        {exp.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    )}
                    <input aria-label="Ціна товару" className="field num !min-h-10 !py-1.5 text-[13.5px]" inputMode="decimal" value={p.amount} onChange={(e) => setParts((ps) => ps.map((x) => (x.key === p.key ? { ...x, amount: e.target.value } : x)))} />
                    <IconButton label="Прибрати позицію" className="!w-9 !h-9" onClick={() => setParts((ps) => ps.filter((x) => x.key !== p.key))}><Trash2 size={15} /></IconButton>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => setParts((ps) => [...ps, { key: partKey++, name: '', amount: '', categoryId: categoryId || exp[0]?.id || '' }])}>Додати позицію</Button>
                <span className={cx('text-[13px] num', splitMismatch || itemsMismatch ? 'text-[#a3324f] font-semibold' : 'text-muted')}>
                  Разом позицій: {partsTotal.toFixed(2)}{docAmount ? ` з ${docAmount.toFixed(2)}` : ''}
                </span>
              </div>
              {(splitMismatch || itemsMismatch) && (
                <p className="text-[13px] text-[#8a4f17] dark:text-[#f3c48f] flex gap-2"><AlertTriangle size={16} className="flex-none mt-0.5" />Сума позицій не дорівнює сумі чека.{split ? ' Виправте ціни або суму, щоб зберегти розділену покупку.' : ' Можливо, якийсь рядок прочитався неточно (на збереження це не впливає).'}</p>
              )}
            </div>
          )}

          <details className="text-[12.5px] text-faint">
            <summary className="cursor-pointer select-none">Розпізнаний текст (номери карток приховано)</summary>
            <pre className="mt-2 whitespace-pre-wrap break-words rounded-2xl bg-surface-2 p-3 max-h-48 overflow-auto font-mono">{scan.safeText || '—'}</pre>
          </details>
          <button type="submit" hidden />
          <FormError error={error} />
        </form>
      )}

      {step === 'saved' && (
        <div className="grid place-items-center gap-3 py-8 text-center">
          <span className="grid place-items-center w-16 h-16 rounded-full bg-blush-soft text-rose"><Check size={30} /></span>
          <p className="font-display text-[24px] font-semibold">Витрату збережено</p>
          <p className="text-[14px] text-muted max-w-sm">Вона вже в історії, статистиці та балансі гаманця {walletCur}. Документ збережено разом із записом.</p>
        </div>
      )}
    </Modal>
  )
}

function DuplicatePanel(props: {
  dup: DupCandidate; newAmount: string; newCur: string; newMerchant: string; newDate: string; newTime: string
  details: boolean; onDetails(): void; onSame(): void; onNew(): void
}) {
  const f = useFmt()
  const { dup } = props
  const high = dup.level === 'high'
  const old = dup.tx
  const row = (label: string, a: ReactNode, b: ReactNode) => (
    <div className="grid grid-cols-[92px_1fr_1fr] gap-2 py-1.5 border-b border-line/70 last:border-0">
      <span className="text-muted">{label}</span><span className="min-w-0 break-words">{a}</span><span className="min-w-0 break-words font-semibold">{b}</span>
    </div>
  )
  return (
    <div role="alert" className={cx('rounded-3xl border-2 p-4 grid gap-3', high ? 'border-rose bg-blush-soft/60' : 'border-[#e8c39a] bg-[#fdf3e8] dark:bg-[#3a2a1c] dark:border-[#6b4a2a]')}>
      <div className="flex items-start gap-3">
        <span className={cx('grid place-items-center w-10 h-10 rounded-2xl flex-none', high ? 'bg-rose text-white' : 'bg-[#f3d3ad] text-[#8a4f17]')}><CopyCheck size={20} /></span>
        <div>
          <p className="font-display text-[21px] font-semibold leading-tight">Можливий дублікат</p>
          <p className="text-[13px] text-muted">{high ? 'Дуже схоже на покупку, яка вже є. Нічого не збережеться, доки ви не оберете.' : 'Схоже на покупку, яка вже є. Перевірте, будь ласка.'}</p>
        </div>
      </div>
      <div className="text-[13px] rounded-2xl bg-surface px-3 py-2">
        {row('', <span className="text-faint">Уже є</span>, <span className="text-faint font-normal">Новий документ</span>)}
        {row('Сума', <span className="num">{f.money(dup.total, old.currency)}</span>, <span className="num">{props.newAmount} {props.newCur}</span>)}
        {row('Продавець', old.scan?.merchant || old.note || '—', props.newMerchant || '—')}
        {row('Дата', `${f.date(old.date, { day: 'numeric', month: 'short' })}${old.scan?.time ? `, ${old.scan.time}` : ''}`, `${props.newDate ? f.date(props.newDate, { day: 'numeric', month: 'short' }) : '—'}${props.newTime ? `, ${props.newTime}` : ''}`)}
        {props.details && row('Джерело', old.scan ? { receipt: 'чек', bank: 'банк', online: 'онлайн' }[old.scan.docType] : 'введено вручну', '')}
      </div>
      <ul className="grid gap-1 text-[13px]">
        {dup.reasons.map((r) => <li key={r} className="flex gap-2"><Check size={14} className="flex-none mt-0.5 text-rose" />{r}</li>)}
      </ul>
      <div className="grid gap-2 sm:grid-cols-3">
        <Button variant="primary" size="sm" icon={<X size={14} />} onClick={props.onSame}>Та сама покупка, не додавати</Button>
        <Button variant="outline" size="sm" icon={<Plus size={14} />} onClick={props.onNew}>Інша покупка, зберегти</Button>
        <Button variant="ghost" size="sm" icon={<FileText size={14} />} onClick={props.onDetails}>{props.details ? 'Сховати деталі' : 'Переглянути деталі'}</Button>
      </div>
    </div>
  )
}

/** Shows the stored picture of a scanned document. */
export function ScanDocViewer({ tx, onClose }: { tx: IncomeExpenseTx; onClose(): void }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  useEffect(() => { void useStore.getState().loadScanDoc(tx.scan?.docId ?? '').then((s) => setSrc(s ?? null)) }, [tx])
  const s = tx.scan
  return (
    <Modal title="Документ" onClose={onClose}>
      <div className="grid gap-3 pb-3">
        {src === undefined ? <p className="text-muted">Завантаження…</p> : src ? <img src={src} alt="Збережений документ" className="w-full rounded-2xl border border-line" /> : <p className="text-muted text-[14px]">Зображення на цьому пристрої немає (наприклад, після відновлення з копії).</p>}
        {s && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
            <dt className="text-muted">Продавець</dt><dd>{s.merchant || '—'}</dd>
            <dt className="text-muted">Сума документа</dt><dd className="num">{s.total}</dd>
            {s.time && <><dt className="text-muted">Час</dt><dd>{s.time}</dd></>}
            {s.receiptNo && <><dt className="text-muted">Номер чека</dt><dd>{s.receiptNo}</dd></>}
            {s.txRef && <><dt className="text-muted">ID транзакції</dt><dd className="break-all">{s.txRef}</dd></>}
            {s.vat && <><dt className="text-muted">ПДВ</dt><dd className="num">{s.vat}</dd></>}
            {!!s.linkedHashes?.length && <><dt className="text-muted">Пов'язані документи</dt><dd>{s.linkedHashes.length}</dd></>}
          </dl>
        )}
      </div>
    </Modal>
  )
}
