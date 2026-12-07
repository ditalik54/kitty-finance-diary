import { useRef, useState } from 'react'
import { Camera } from 'lucide-react'
import { Button, Modal } from '../../components/ui'
import { useUi } from '../../state/ui'
import { recognizeReceipt } from '../../lib/ocr'
import { parseReceipt, usefulGuess, type ReceiptGuess } from '../../domain/receipt'

/** "Photo of the receipt" button: reads the photo on the device and hands back what it found. */
export function ReceiptScanButton({ onResult, variant = 'soft', label = 'Фото чеку' }: { onResult(g: ReceiptGuess, text: string): void; variant?: 'soft' | 'outline' | 'primary'; label?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const toast = useUi((s) => s.toast)
  const [progress, setProgress] = useState<{ p: number; label: string } | null>(null)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    setProgress({ p: 0, label: 'Готую фото…' })
    try {
      const text = await recognizeReceipt(file, (p, l) => setProgress({ p, label: l }))
      const g = parseReceipt(text)
      if (!usefulGuess(g)) toast('Не вдалося прочитати чек. Сфотографуйте ближче, рівно й при світлі або заповніть вручну.', 'error')
      onResult(g, text)
    } catch {
      toast('Розпізнавання недоступне. Перевірте інтернет під час першого запуску або заповніть вручну.', 'error')
    } finally {
      setProgress(null)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      <Button variant={variant} icon={<Camera size={16} />} onClick={() => input.current?.click()} disabled={!!progress}>{label}</Button>
      {progress && (
        <Modal title="Читаю чек" onClose={() => undefined}>
          <div className="grid gap-3 pb-3">
            <p className="text-[14px] text-muted">{progress.label} Усе відбувається на вашому телефоні, фото нікуди не надсилається.</p>
            <div className="h-2.5 rounded-full bg-blush-soft overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress.p * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full bg-rose rounded-full transition-[width] duration-300" style={{ width: `${Math.max(4, progress.p * 100)}%` }} />
            </div>
            <p className="text-[12.5px] text-faint">Перший раз завантажується близько 6 МБ, далі працює й без інтернету.</p>
          </div>
        </Modal>
      )}
    </>
  )
}
