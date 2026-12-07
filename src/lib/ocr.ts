/**
 * On-device text recognition (Tesseract, Polish + English). The engine and language
 * files are served next to the page from ./ocr/, so nothing leaves the phone and it
 * works offline once loaded. The ~6 MB of files are downloaded on first use only.
 */
type Progress = (fraction: number, label: string) => void

/** Shrinks big phone photos (faster, same accuracy) and fixes their orientation. */
async function prepare(file: File): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions)
  const max = 2200
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  const ctx = c.getContext('2d')!
  ctx.filter = 'grayscale(1) contrast(1.25)'
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  // Dark-mode screenshots (light text on dark): invert so the text becomes dark on light.
  const sample = ctx.getImageData(0, 0, c.width, c.height).data
  let sum = 0, n = 0
  for (let i = 0; i < sample.length; i += 4 * 97) { sum += sample[i]; n++ }
  if (n && sum / n < 110) {
    ctx.filter = 'invert(1)'
    ctx.drawImage(c, 0, 0)
    ctx.filter = 'none'
  }
  return c
}

export async function recognizeReceipt(file: File, onProgress?: Progress): Promise<string> {
  return (await recognizeImage(file, onProgress)).text
}

/** A recognised word with its box as fractions of the image size (0..1). */
export interface OcrWord { text: string; x0: number; y0: number; x1: number; y1: number }

export async function recognizeImage(file: File, onProgress?: Progress): Promise<{ text: string; words: OcrWord[] }> {
  const base = new URL('ocr/', location.href).href
  onProgress?.(0.02, 'Готую фото…')
  const [{ createWorker }, image] = await Promise.all([import('tesseract.js'), prepare(file)])
  onProgress?.(0.08, 'Завантажую розпізнавання…')
  const worker = await createWorker(['pol', 'eng'], 1, {
    workerPath: base + 'worker.min.js',
    corePath: base,
    langPath: base,
    gzip: true,
    workerBlobURL: false,
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(0.3 + m.progress * 0.7, 'Читаю чек…')
      else if (m.status.startsWith('loading')) onProgress?.(0.08 + m.progress * 0.2, 'Завантажую розпізнавання…')
    },
  })
  try {
    const { data } = await worker.recognize(image, {}, { text: true, blocks: true })
    const words: OcrWord[] = []
    for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const w of l.words) {
      words.push({ text: w.text, x0: w.bbox.x0 / image.width, y0: w.bbox.y0 / image.height, x1: w.bbox.x1 / image.width, y1: w.bbox.y1 / image.height })
    }
    return { text: data.text, words }
  } finally {
    await worker.terminate()
  }
}
