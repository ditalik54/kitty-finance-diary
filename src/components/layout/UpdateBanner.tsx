import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'

/**
 * When the app comes back to the screen (or every 10 minutes), checks whether a newer
 * build was published and offers to reload. Data lives on the device and is not affected.
 */
export function UpdateBanner() {
  const [fresh, setFresh] = useState(false)
  useEffect(() => {
    if (!/^https?:$/.test(location.protocol) || typeof __APP_VERSION__ === 'undefined') return
    let stop = false
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return
      try {
        const r = await fetch(new URL('version.json', location.href), { cache: 'no-store' })
        if (!r.ok) return
        const { version } = (await r.json()) as { version?: string }
        if (version && version !== __APP_VERSION__ && version > __APP_VERSION__) setFresh(true)
      } catch { /* offline: try again later */ }
    }
    void check()
    const onVis = () => void check()
    document.addEventListener('visibilitychange', onVis)
    const t = setInterval(check, 10 * 60_000)
    return () => { stop = true; document.removeEventListener('visibilitychange', onVis); clearInterval(t) }
  }, [])
  if (!fresh) return null
  return (
    <div className="fixed z-[55] inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] lg:bottom-6 flex justify-center px-4 pointer-events-none">
      <button type="button" onClick={() => location.reload()} className="pointer-events-auto flex items-center gap-2.5 rounded-full bg-rose text-white dark:text-[#2a1018] px-5 min-h-12 shadow-xl text-[14.5px] font-semibold anim-sheet">
        <RefreshCw size={17} />
        Є нова версія Kitty · Оновити
      </button>
    </div>
  )
}
