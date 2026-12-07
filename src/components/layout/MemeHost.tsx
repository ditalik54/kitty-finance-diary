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
    const t = setTimeout(() => setKind(null), 2000)
    return () => clearTimeout(t)
  }, [kind, n])
  if (!kind) return null
  const m = MEMES[kind]
  // A tiny sticker (about 1 cm) that slides in at the right edge for two seconds and never blocks the screen.
  return createPortal(
    <img
      key={n}
      src={m.src}
      alt={m.caption}
      title={m.caption}
      role="img"
      data-testid={`meme-${kind}`}
      className="meme-peek fixed z-[70] right-2 top-[42%] w-11 h-11 rounded-xl object-cover shadow-lg ring-2 ring-white dark:ring-[#2a2026] pointer-events-none"
    />,
    document.body,
  )
}
