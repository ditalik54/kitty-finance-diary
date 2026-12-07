import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import salaryCat from '../../assets/salary-cat.webp'
import debtCat from '../../assets/debt-cat.webp'
import repayMonkey from '../../assets/repay.webp'

/** Little celebration memes: the money cat for a salary, the shocked cat for a new debt, the calm monkey for a repayment. */
const MEMES = {
  salary: { src: salaryCat, alt: 'Кіт із монетами', caption: 'Зарплата прийшла! 💰' },
  debt: { src: debtCat, alt: 'Шокований кіт', caption: 'Ой… новий борг 🙀' },
  repay: { src: repayMonkey, alt: 'Спокійна мавпочка', caption: 'Борг погашено. Видихаємо 😌' },
} as const
export type MemeKind = keyof typeof MEMES

let listener: ((k: MemeKind) => void) | null = null
export function showMeme(kind: MemeKind) {
  listener?.(kind)
}

export function MemeHost() {
  const [kind, setKind] = useState<MemeKind | null>(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    listener = (k) => { setKind(k); setN((x) => x + 1) }
    return () => { listener = null }
  }, [])
  useEffect(() => {
    if (!kind) return
    const t = setTimeout(() => setKind(null), 4000)
    return () => clearTimeout(t)
  }, [kind, n])
  if (!kind) return null
  const m = MEMES[kind]
  return createPortal(
    <div
      role="dialog"
      aria-label={m.caption}
      data-testid={`meme-${kind}`}
      onClick={() => setKind(null)}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 backdrop-blur-[2px] px-6 anim-fade cursor-pointer"
    >
      <figure key={n} className="anim-sheet w-full max-w-[340px] rounded-[28px] bg-white dark:bg-[#2a2026] p-3 shadow-2xl text-center">
        <img src={m.src} alt={m.alt} className="w-full rounded-[20px] object-cover" />
        <figcaption className="font-display text-[26px] font-semibold mt-3 mb-1">{m.caption}</figcaption>
        <p className="text-muted text-[13px] mb-1">Торкніться, щоб закрити</p>
      </figure>
    </div>,
    document.body,
  )
}
