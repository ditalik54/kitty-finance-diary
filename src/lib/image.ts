/** Loads a picked photo into an <img> (Safari converts HEIC from the photo library to JPEG for <input type=file>). */
export async function loadImage(file: File): Promise<HTMLImageElement> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name)) throw new Error('Оберіть файл зображення.')
  if (file.size > 40 * 1024 * 1024) throw new Error('Фото завелике (понад 40 МБ).')
  const url = URL.createObjectURL(file)
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image()
    i.onload = () => resolve(i)
    i.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не вдалося відкрити це фото. Спробуйте JPEG або PNG.')) }
    i.src = url
  })
}

export interface CropState {
  /** Offset of the image centre from the frame centre, in frame pixels. */
  x: number
  y: number
  /** Zoom on top of the "cover" fit (1 = fills the frame). */
  zoom: number
  /** Rotation in degrees. */
  rotation: number
}

/** Scale at which the (rotated) image just covers a square frame of side `frame`. */
export function coverScale(img: HTMLImageElement, rotation: number, frame: number) {
  const r = (rotation * Math.PI) / 180
  const w = img.naturalWidth, h = img.naturalHeight
  const bw = Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r))
  const bh = Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r))
  return Math.max(frame / bw, frame / bh)
}

/** Draws exactly what the editor frame shows into a square JPEG data URL. */
export function renderCrop(img: HTMLImageElement, c: CropState, frame: number, size = 360): string {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Браузер не може обробити фото.')
  const k = size / frame
  ctx.fillStyle = '#fdeef2'
  ctx.fillRect(0, 0, size, size)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(size / 2 + c.x * k, size / 2 + c.y * k)
  ctx.rotate((c.rotation * Math.PI) / 180)
  const s = coverScale(img, c.rotation, frame) * c.zoom * k
  ctx.scale(s, s)
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2)
  return canvas.toDataURL('image/jpeg', 0.88)
}

export const isAvatar = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(v) && v.length < 2_000_000
