import { useEffect, useState } from 'react'
import { Smartphone, Laptop, Loader2 } from 'lucide-react'

/** Just for fun: when the site opens, a little "transferring from the phone to the iMac" note. No data moves. */
export function PhoneSync() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (sessionStorage.getItem('kitty-joke-sync')) return
    sessionStorage.setItem('kitty-joke-sync', '1')
    setShow(true)
    const t = setTimeout(() => setShow(false), 4000)
    return () => clearTimeout(t)
  }, [])
  if (!show) return null
  return (
    <div role="status" data-testid="phone-sync" onClick={() => setShow(false)} className="fixed z-[65] top-[calc(12px+env(safe-area-inset-top))] inset-x-0 flex justify-center px-4 anim-sheet">
      <div className="max-w-[440px] w-full rounded-2xl bg-[#2a2026] text-white shadow-2xl px-4 py-3 flex items-center gap-3 cursor-pointer">
        <span className="flex items-center gap-1 text-[#ffb3c7] flex-none">
          <Smartphone size={18} />
          <Loader2 size={14} className="animate-spin" />
          <Laptop size={18} />
        </span>
        <span className="text-[13.5px] font-semibold leading-snug">Спроба передачі даних з телефону на iMac…</span>
      </div>
    </div>
  )
}
