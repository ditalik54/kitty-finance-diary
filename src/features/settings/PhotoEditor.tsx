import { useEffect, useRef, useState } from 'react'
import { RotateCcw, RotateCw, ZoomIn, ZoomOut, Undo2 } from 'lucide-react'
import { Button, IconButton, Modal } from '../../components/ui'
import { coverScale, renderCrop, type CropState } from '../../lib/image'

const FRAME = 280
const START: CropState = { x: 0, y: 0, zoom: 1, rotation: 0 }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/**
 * Crop & rotate: drag to move, pinch or slider to zoom, two-finger twist,
 * buttons or slider to rotate. What is inside the frame is what gets saved.
 */
export function PhotoEditor({ img, onCancel, onSave }: { img: HTMLImageElement; onCancel(): void; onSave(dataUrl: string): void }) {
  const [c, setC] = useState<CropState>(START)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ dist: number; angle: number; zoom: number; rotation: number } | null>(null)
  const frame = useRef<HTMLDivElement>(null)

  useEffect(() => () => URL.revokeObjectURL(img.src), [img])

  const scale = coverScale(img, c.rotation, FRAME) * c.zoom

  const twoFinger = () => {
    const [a, b] = [...pointers.current.values()]
    return { dist: Math.hypot(b.x - a.x, b.y - a.y), angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI }
  }

  const onDown = (e: React.PointerEvent) => {
    frame.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) gesture.current = { ...twoFinger(), zoom: c.zoom, rotation: c.rotation }
  }
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y
      setC((s) => ({ ...s, x: s.x + dx, y: s.y + dy }))
    } else if (pointers.current.size === 2 && gesture.current) {
      const g = twoFinger()
      const zoom = clamp(gesture.current.zoom * (g.dist / gesture.current.dist), 0.5, 6)
      const rotation = gesture.current.rotation + (g.angle - gesture.current.angle)
      setC((s) => ({ ...s, zoom, rotation }))
    }
  }
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) gesture.current = null
  }
  const onWheel = (e: React.WheelEvent) => setC((s) => ({ ...s, zoom: clamp(s.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 0.5, 6) }))

  const fine = ((((c.rotation % 90) + 135) % 90) - 45) // -45..45 part of the angle
  const setFine = (v: number) => setC((s) => ({ ...s, rotation: s.rotation - fine + v }))

  return (
    <Modal
      title="Редагувати фото"
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>Скасувати</Button>
          <Button variant="primary" onClick={() => onSave(renderCrop(img, c, FRAME))}>Зберегти</Button>
        </>
      }
    >
      <div className="grid gap-4 justify-items-center pb-2">
        <div
          ref={frame}
          className="relative overflow-hidden rounded-[36px] bg-blush-soft ring-2 ring-rose/40 select-none cursor-grab active:cursor-grabbing"
          style={{ width: FRAME, height: FRAME, touchAction: 'none' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onWheel={onWheel}
          aria-label="Область обрізання: перетягніть фото, щоб пересунути"
        >
          <img
            src={img.src}
            alt=""
            draggable={false}
            className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
            style={{
              width: img.naturalWidth,
              height: img.naturalHeight,
              transform: `translate(-50%, -50%) translate(${c.x}px, ${c.y}px) rotate(${c.rotation}deg) scale(${scale})`,
            }}
          />
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'linear-gradient(to right, rgb(255 255 255 / .35) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / .35) 1px, transparent 1px)', backgroundSize: `${FRAME / 3}px ${FRAME / 3}px` }} />
        </div>
        <p className="text-[13px] text-muted text-center">Перетягніть фото пальцем. Двома пальцями можна збільшити й повернути.</p>

        <div className="w-full grid gap-3">
          <div className="flex items-center gap-2">
            <IconButton label="Зменшити" onClick={() => setC((s) => ({ ...s, zoom: clamp(s.zoom / 1.15, 0.5, 6) }))}><ZoomOut size={18} /></IconButton>
            <input aria-label="Масштаб" type="range" min={0.5} max={6} step={0.01} value={c.zoom} onChange={(e) => setC((s) => ({ ...s, zoom: Number(e.target.value) }))} className="flex-1 accent-[var(--rose)]" />
            <IconButton label="Збільшити" onClick={() => setC((s) => ({ ...s, zoom: clamp(s.zoom * 1.15, 0.5, 6) }))}><ZoomIn size={18} /></IconButton>
          </div>
          <div className="flex items-center gap-2">
            <IconButton label="Повернути вліво на 90°" onClick={() => setC((s) => ({ ...s, rotation: s.rotation - 90 }))}><RotateCcw size={18} /></IconButton>
            <input aria-label="Нахил" type="range" min={-45} max={45} step={0.5} value={fine} onChange={(e) => setFine(Number(e.target.value))} className="flex-1 accent-[var(--rose)]" />
            <IconButton label="Повернути вправо на 90°" onClick={() => setC((s) => ({ ...s, rotation: s.rotation + 90 }))}><RotateCw size={18} /></IconButton>
          </div>
          <div className="flex justify-between text-[12.5px] text-faint num">
            <span>Масштаб {Math.round(c.zoom * 100)}%</span>
            <span>Кут {Math.round(((c.rotation % 360) + 360) % 360)}°</span>
          </div>
          <Button variant="ghost" size="sm" className="justify-self-center" icon={<Undo2 size={15} />} onClick={() => setC(START)}>Скинути</Button>
        </div>
      </div>
    </Modal>
  )
}
