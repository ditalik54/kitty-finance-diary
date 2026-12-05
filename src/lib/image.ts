/** Turns a picked photo into a small square JPEG data URL (center crop), so it fits comfortably in storage and backups. */
export async function fileToAvatar(file: File, size = 320): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Оберіть файл зображення.')
  if (file.size > 25 * 1024 * 1024) throw new Error('Фото завелике (понад 25 МБ).')
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('Не вдалося відкрити це фото. Спробуйте JPEG або PNG.'))
      i.src = url
    })
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const sx = (img.naturalWidth - side) / 2
    const sy = (img.naturalHeight - side) / 2
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Браузер не може обробити фото.')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
    return canvas.toDataURL('image/jpeg', 0.86)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const isAvatar = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(v) && v.length < 2_000_000
