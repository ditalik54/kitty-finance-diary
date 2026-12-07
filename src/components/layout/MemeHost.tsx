import type React from 'react'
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

import { playMemeSound } from '../../lib/meowSound'

let listener: ((k: MemeKind) => void) | null = null
export function showMeme(kind: MemeKind) {
  listener?.(kind)
  playMemeSound(kind)
}

export function MemeHost() {
  const [kind, setKind] = useState<MemeKind | null>(null)
  const [n, setN] = useState(0)
  const [spot, setSpot] = useState({ left: false, top: 40, tilt: 0 })
  useEffect(() => {
    listener = (k) => {
      setSpot({ left: Math.random() < 0.5, top: 14 + Math.random() * 60, tilt: Math.round(Math.random() * 30 - 15) })
      setKind(k)
      setN((x) => x + 1)
    }
    return () => { listener = null }
  }, [])
  useEffect(() => {
    if (!kind) return
    const t = setTimeout(() => setKind(null), 2000)
    return () => clearTimeout(t)
  }, [kind, n])
  if (!kind) return null
  const m = MEMES[kind]
  // A small sticker that pops in at a random spot along either edge, slightly tilted, for two seconds.
  const left = spot.left
  const style = {
    top: `${spot.top}%`,
    [left ? 'left' : 'right']: '8px',
    '--meme-from': left ? '-160%' : '160%',
    '--meme-tilt': `${spot.tilt}deg`,
  } as React.CSSProperties
  return createPortal(
    <img
      key={n}
      src={m.src}
      alt={m.caption}
      title={m.caption}
      role="img"
      data-testid={`meme-${kind}`}
      style={style}
      className="meme-peek fixed z-[70] w-16 h-16 rounded-2xl object-cover shadow-lg ring-2 ring-white dark:ring-[#2a2026] pointer-events-none"
    />,
    document.body,
  )
}
