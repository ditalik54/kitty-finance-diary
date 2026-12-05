import type { AppData } from '../domain/types'

/**
 * Optional, opt-in private sync between devices. It only works when the app
 * runs as a Claude artifact; the data goes to the viewer's private subtree
 * (data/users/<id>/), which nobody else, the artifact owner included, can read.
 * Nothing is sent unless the user turns sync on in Settings.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type DocRef = { get(): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> }
type Db = { collection(path: string): { doc(id: string): DocRef } }

const CHUNK = 180_000

export interface CloudMeta { updatedAt: number; chunks: number; deviceId: string }

let cached: Promise<{ db: Db; uid: string } | null> | null = null

function claudeUse(name: string): Promise<unknown> | null {
  const c = (window as any).claude
  if (!c || typeof c.use !== 'function') return null
  return c.use(name)
}

export function cloudHandle(): Promise<{ db: Db; uid: string } | null> {
  if (!cached) {
    cached = (async () => {
      const pDb = claudeUse('db')
      const pUser = claudeUse('user')
      if (!pDb || !pUser) return null
      const timeout = new Promise<null>((r) => setTimeout(() => r(null), 10_000))
      const [db, user] = (await Promise.race([Promise.all([pDb, pUser]), timeout.then(() => [null, null])])) as [Db | null, any]
      if (!db || !user) return null
      const uid = await user.id()
      return uid ? { db, uid: String(uid) } : null
    })().catch(() => null)
  }
  return cached
}

const col = (h: { db: Db; uid: string }) => h.db.collection(`data/users/${h.uid}`)

export async function cloudMeta(): Promise<CloudMeta | null> {
  const h = await cloudHandle()
  if (!h) throw new Error('Приватна синхронізація працює лише тоді, коли щоденник відкрито на claude.ai.')
  const snap = await col(h).doc('kitty-meta').get()
  return snap.exists ? (snap.data() as unknown as CloudMeta) : null
}

export async function cloudPull(): Promise<{ data: AppData; meta: CloudMeta } | null> {
  const h = await cloudHandle()
  if (!h) throw new Error('Приватна синхронізація тут недоступна.')
  const metaSnap = await col(h).doc('kitty-meta').get()
  if (!metaSnap.exists) return null
  const meta = metaSnap.data() as unknown as CloudMeta
  let json = ''
  for (let i = 0; i < meta.chunks; i++) {
    const s = await col(h).doc(`kitty-chunk-${i}`).get()
    if (!s.exists) throw new Error('Хмарна копія неповна. Спробуйте ще раз за мить.')
    json += String((s.data() as { part: string }).part)
  }
  return { data: JSON.parse(json) as AppData, meta }
}

export async function cloudPush(data: AppData, deviceId: string): Promise<CloudMeta> {
  const h = await cloudHandle()
  if (!h) throw new Error('Приватна синхронізація тут недоступна.')
  const json = JSON.stringify({ ...data, settings: { ...data.settings } })
  const parts: string[] = []
  for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK))
  if (!parts.length) parts.push('')
  const prev = await col(h).doc('kitty-meta').get()
  const prevChunks = prev.exists ? Number((prev.data() as unknown as CloudMeta).chunks) || 0 : 0
  for (let i = 0; i < parts.length; i++) await col(h).doc(`kitty-chunk-${i}`).set({ part: parts[i] })
  const meta: CloudMeta = { updatedAt: Date.now(), chunks: parts.length, deviceId }
  await col(h).doc('kitty-meta').set(meta as unknown as Record<string, unknown>)
  for (let i = parts.length; i < prevChunks; i++) await col(h).doc(`kitty-chunk-${i}`).delete()
  return meta
}

export async function cloudErase(): Promise<void> {
  const h = await cloudHandle()
  if (!h) return
  const prev = await col(h).doc('kitty-meta').get()
  const n = prev.exists ? Number((prev.data() as unknown as CloudMeta).chunks) || 0 : 0
  await col(h).doc('kitty-meta').delete()
  for (let i = 0; i < n; i++) await col(h).doc(`kitty-chunk-${i}`).delete()
}

/** Offers a generated file. Uses the artifact downloads capability when present, else a normal browser download. */
export async function saveFile(filename: string, data: string, mime: string): Promise<'saved' | 'declined'> {
  const p = claudeUse('downloads')
  const dl = p ? ((await Promise.race([p, new Promise((r) => setTimeout(() => r(null), 3000))])) as any) : null
  if (dl && typeof dl.save === 'function') {
    try {
      await dl.save({ filename, data: new Blob([data], { type: mime }) })
      return 'saved'
    } catch (e: any) {
      if (e?.code === 'declined') return 'declined'
      if (e?.code === 'rate_limited') throw new Error('Інше збереження вже чекає на вашу відповідь.')
      if (e?.code === 'host_unavailable') throw new Error('Тут застосунок не може зберігати файли. Відкрийте щоденник у браузері, щоб експортувати.')
      throw new Error('Не вдалося зберегти файл.')
    }
  }
  const url = URL.createObjectURL(new Blob([data], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'saved'
}
