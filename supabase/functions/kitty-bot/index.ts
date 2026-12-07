// Kitty Finance Diary: Telegram bot server (Supabase Edge Function, Deno).
//
// One function, three doors:
//   1. Telegram webhook   — header X-Telegram-Bot-Api-Secret-Token must match TELEGRAM_WEBHOOK_SECRET.
//   2. Scheduler (cron)   — header X-Kitty-Cron must match KITTY_CRON_SECRET: sends due jobs and daily reports.
//   3. App API            — headers X-Kitty-Account + X-Kitty-Secret (the device's own secret; only its hash is stored).
//
// The bot token never leaves the server. Data lives in kitty_* tables that the public API cannot touch.

import { createClient } from 'jsr:@supabase/supabase-js@2'
import { buildStatsText, type Summary } from './stats.ts'

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
const WEBHOOK_SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? ''
const CRON_SECRET = Deno.env.get('KITTY_CRON_SECRET') ?? ''
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

const LINK_TTL_MIN = 15
const MAX_ATTEMPTS = 8
const KEEP_BACKUPS = 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-kitty-account, x-kitty-secret, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// ---------- helpers ----------

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
function randomToken(bytes = 24): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function safeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}
async function log(level: 'info' | 'warn' | 'error', message: string, accountId?: string) {
  console[level === 'info' ? 'log' : level](`[kitty] ${message}`)
  await db.from('kitty_log').insert({ level, message: message.slice(0, 2000), account_id: accountId ?? null })
}

type TgResult = { ok: boolean; status: number; description?: string; retryAfter?: number; result?: Record<string, unknown> }
async function tg(method: string, body: Record<string, unknown> | FormData): Promise<TgResult> {
  if (!BOT_TOKEN) return { ok: false, status: 0, description: 'TELEGRAM_BOT_TOKEN не задано на сервері' }
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, body instanceof FormData
      ? { method: 'POST', body }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await res.json().catch(() => ({}))
    return { ok: !!j.ok, status: res.status, description: j.description, retryAfter: j.parameters?.retry_after, result: j.result }
  } catch (e) {
    return { ok: false, status: 0, description: e instanceof Error ? e.message : String(e) }
  }
}
const sendText = (chatId: number, text: string) => tg('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true })

async function config(key: string): Promise<string | null> {
  const { data } = await db.from('kitty_config').select('value').eq('key', key).maybeSingle()
  return data?.value ?? null
}
async function setConfig(key: string, value: string) {
  await db.from('kitty_config').upsert({ key, value, updated_at: new Date().toISOString() })
}

/** Points Telegram at this function once (and again if the address changes). Returns the bot's username. */
async function ensureBot(): Promise<string> {
  let username = await config('bot_username')
  if (!username) {
    const me = await tg('getMe', {})
    if (!me.ok) throw new Error(`Бот не відповідає: ${me.description ?? me.status}`)
    username = String(me.result?.username ?? '')
    await setConfig('bot_username', username)
  }
  const hookUrl = `${SUPABASE_URL}/functions/v1/kitty-bot`
  if ((await config('webhook_url')) !== hookUrl) {
    if (!WEBHOOK_SECRET) throw new Error('TELEGRAM_WEBHOOK_SECRET не задано на сервері')
    const r = await tg('setWebhook', { url: hookUrl, secret_token: WEBHOOK_SECRET, allowed_updates: ['message'], drop_pending_updates: true })
    if (!r.ok) throw new Error(`Не вдалося налаштувати вебхук: ${r.description}`)
    await tg('setMyCommands', { commands: [
      { command: 'stats', description: 'Актуальна статистика' },
      { command: 'backup', description: 'Остання резервна копія файлом' },
      { command: 'stop', description: 'Від’єднати Telegram' },
    ] })
    await setConfig('webhook_url', hookUrl)
  }
  return username
}

// ---------- outbox ----------

async function enqueue(accountId: string, job: { kind: 'text'; text: string } | { kind: 'document'; backupId: number; text?: string }, dedupeKey: string) {
  const { error } = await db.from('kitty_outbox').insert({
    account_id: accountId,
    kind: job.kind,
    text: job.text ?? null,
    backup_id: job.kind === 'document' ? job.backupId : null,
    dedupe_key: dedupeKey,
  })
  // 23505 = this exact job was queued before: a repeat of the same operation, so nothing to do.
  if (error && error.code !== '23505') throw error
}

/** Sends due jobs. Never throws: failures are rescheduled with backoff and logged. */
async function processOutbox(limit = 20) {
  const { data: jobs, error } = await db.rpc('kitty_claim_jobs', { n: limit })
  if (error) { await log('error', `claim: ${error.message}`); return }
  for (const job of jobs ?? []) {
    const { data: acc } = await db.from('kitty_accounts').select('tg_chat_id').eq('id', job.account_id).maybeSingle()
    if (!acc?.tg_chat_id) { await db.from('kitty_outbox').update({ status: 'skipped', last_error: 'Telegram не підключено', locked_until: null }).eq('id', job.id); continue }
    let r: TgResult
    if (job.kind === 'text') {
      r = await sendText(acc.tg_chat_id, job.text)
    } else {
      const { data: b } = await db.from('kitty_backups').select('filename, content').eq('id', job.backup_id).maybeSingle()
      if (!b) { await db.from('kitty_outbox').update({ status: 'skipped', last_error: 'Копію вже видалено', locked_until: null }).eq('id', job.id); continue }
      const fd = new FormData()
      fd.append('chat_id', String(acc.tg_chat_id))
      fd.append('caption', job.text ?? 'Резервна копія Kitty')
      fd.append('document', new Blob([JSON.stringify(b.content, null, 2)], { type: 'application/json' }), b.filename)
      r = await tg('sendDocument', fd)
    }
    if (r.ok) {
      await db.from('kitty_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), locked_until: null, last_error: null }).eq('id', job.id)
      continue
    }
    // 400/403: the chat is gone or the bot was blocked; retrying will not help.
    const permanent = r.status === 400 || r.status === 403 || job.attempts >= MAX_ATTEMPTS
    const wait = r.retryAfter ? r.retryAfter : Math.min(3600, 30 * 2 ** (job.attempts - 1))
    await db.from('kitty_outbox').update({
      status: permanent ? 'failed' : 'pending',
      next_attempt_at: new Date(Date.now() + wait * 1000).toISOString(),
      locked_until: null,
      last_error: `${r.status} ${r.description ?? ''}`.trim(),
    }).eq('id', job.id)
    await log(permanent ? 'error' : 'warn', `job ${job.id} (${job.kind}) ${r.status} ${r.description ?? ''}${permanent ? '' : `, повтор через ${wait} с`}`, job.account_id)
    if (r.status === 429) break // the whole bot is rate-limited: stop this round
  }
}

// ---------- stats ----------

async function nbpRates(): Promise<{ EUR: number; USD: number; date: string } | null> {
  try {
    const r = await fetch('https://api.nbp.pl/api/exchangerates/tables/A/?format=json', { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    const [t] = await r.json()
    const rate = (code: string) => Number(t.rates.find((x: { code: string }) => x.code === code)?.mid)
    return { EUR: rate('EUR'), USD: rate('USD'), date: t.effectiveDate }
  } catch {
    return null
  }
}

async function statsFor(accountId: string): Promise<string> {
  const { data: acc } = await db.from('kitty_accounts').select('summary, summary_at, tz').eq('id', accountId).single()
  if (!acc?.summary) return 'MY FINANCE\nЩе немає даних. Відкрийте Kitty на телефоні, щоб застосунок надіслав актуальний стан.'
  const rates = (await nbpRates()) ?? { ...(acc.summary as Summary).rates, fromApp: true }
  return buildStatsText(acc.summary as Summary, rates, new Date(), acc.summary_at ? new Date(acc.summary_at) : null, acc.tz)
}

function localParts(tz: string, d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

async function dailyReports() {
  const { data: list } = await db.from('kitty_accounts').select('id, tz, daily_time, last_daily_date').eq('daily_stats', true).not('tg_chat_id', 'is', null)
  for (const a of list ?? []) {
    let now
    try { now = localParts(a.tz) } catch { now = localParts('Europe/Warsaw') }
    if (now.time < a.daily_time || a.last_daily_date === now.date) continue
    await db.from('kitty_accounts').update({ last_daily_date: now.date }).eq('id', a.id)
    await enqueue(a.id, { kind: 'text', text: await statsFor(a.id) }, `daily:${a.id}:${now.date}`)
  }
}

// ---------- webhook ----------

async function onTelegram(update: Record<string, any>) {
  // Each update is handled once, even if Telegram delivers it again.
  const { error: dup } = await db.from('kitty_tg_updates').insert({ update_id: update.update_id })
  if (dup) return
  const msg = update.message
  if (!msg?.chat || msg.chat.type !== 'private' || typeof msg.text !== 'string') return
  const chatId: number = msg.chat.id
  const text: string = msg.text.trim()
  const { data: acc } = await db.from('kitty_accounts').select('id').eq('tg_chat_id', chatId).maybeSingle()

  if (text.startsWith('/start')) {
    const token = text.split(/\s+/)[1] ?? ''
    if (!token) {
      await sendText(chatId, acc ? 'Telegram уже підключено до Kitty. Команди: /stats, /backup, /stop.' : 'Щоб підключити Telegram, відкрийте Kitty → Налаштування → Telegram і натисніть «Підключити Telegram».')
      return
    }
    const hash = await sha256(token)
    // Claim the token atomically: only one /start can use it, and only before it expires.
    const { data: claimed } = await db.from('kitty_link_tokens').update({ used_at: new Date().toISOString() })
      .eq('token_hash', hash).is('used_at', null).gt('expires_at', new Date().toISOString()).select('account_id').maybeSingle()
    if (!claimed) { await sendText(chatId, 'Посилання недійсне або застаріле. Створіть нове в застосунку Kitty.'); return }
    if (acc && acc.id !== claimed.account_id) {
      await sendText(chatId, 'Цей Telegram уже підключено до іншого щоденника Kitty. Спершу від’єднайте його там або надішліть /stop.')
      return
    }
    const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || 'Telegram'
    // A diary has one chat; a new link replaces the previous chat.
    await db.from('kitty_accounts').update({ tg_chat_id: chatId, tg_name: name, linked_at: new Date().toISOString() }).eq('id', claimed.account_id)
    await sendText(chatId, 'Telegram підключено до Kitty.\nСюди надходитимуть резервні копії файлом JSON і повідомлення про зміни.\nКоманди: /stats, /backup, /stop.')
    await log('info', 'telegram linked', claimed.account_id)
    return
  }
  if (!acc) { await sendText(chatId, 'Цей Telegram не підключено. Відкрийте Kitty → Налаштування → Telegram.'); return }
  if (text === '/stats') { await enqueue(acc.id, { kind: 'text', text: await statsFor(acc.id) }, `cmd:${update.update_id}`); return }
  if (text === '/backup') {
    const { data: b } = await db.from('kitty_backups').select('id').eq('account_id', acc.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!b) await sendText(chatId, 'Резервних копій ще немає. Створіть її в застосунку.')
    else await enqueue(acc.id, { kind: 'document', backupId: b.id, text: 'Остання резервна копія Kitty' }, `cmd:${update.update_id}`)
    return
  }
  if (text === '/stop') {
    await db.from('kitty_accounts').update({ tg_chat_id: null, tg_name: null, linked_at: null }).eq('id', acc.id)
    await sendText(chatId, 'Telegram від’єднано. Повідомлення більше не надходитимуть.')
    return
  }
  await sendText(chatId, 'Команди: /stats — статистика, /backup — остання копія, /stop — від’єднати.')
}

// ---------- app API ----------

async function authAccount(req: Request): Promise<{ id: string } | null> {
  const id = req.headers.get('x-kitty-account') ?? ''
  const secret = req.headers.get('x-kitty-secret') ?? ''
  if (!/^[0-9a-f-]{36}$/.test(id) || secret.length < 32) return null
  const { data } = await db.from('kitty_accounts').select('id, secret_hash').eq('id', id).maybeSingle()
  if (!data || !safeEqual(data.secret_hash, await sha256(secret))) return null
  return { id: data.id }
}

async function status(accountId: string) {
  const { data: a } = await db.from('kitty_accounts')
    .select('tg_chat_id, tg_name, linked_at, auto_backup, auto_messages, daily_stats, daily_time, tz, last_backup_at, summary_at').eq('id', accountId).single()
  if (!a) throw new Error('Акаунт не знайдено')
  const { count: pending } = await db.from('kitty_outbox').select('id', { count: 'exact', head: true }).eq('account_id', accountId).eq('status', 'pending')
  const { data: failed } = await db.from('kitty_outbox').select('last_error, created_at').eq('account_id', accountId).eq('status', 'failed').order('id', { ascending: false }).limit(1).maybeSingle()
  return {
    linked: !!a.tg_chat_id,
    name: a.tg_name,
    linkedAt: a.linked_at,
    autoBackup: a.auto_backup,
    autoMessages: a.auto_messages,
    dailyStats: a.daily_stats,
    dailyTime: a.daily_time,
    tz: a.tz,
    lastBackupAt: a.last_backup_at,
    lastSyncAt: a.summary_at,
    pending: pending ?? 0,
    lastError: failed?.last_error ?? null,
    botReady: !!BOT_TOKEN,
  }
}

async function api(req: Request, body: Record<string, any>): Promise<Response> {
  const action = String(body.action ?? '')
  if (action === 'register') {
    const secret = randomToken(32)
    const { data, error } = await db.from('kitty_accounts').insert({ secret_hash: await sha256(secret) }).select('id').single()
    if (error) throw error
    return json({ accountId: data.id, secret })
  }
  const acc = await authAccount(req)
  if (!acc) return json({ error: 'Невідомий пристрій. Підключіть Telegram заново.' }, 401)

  switch (action) {
    case 'status':
      return json(await status(acc.id))

    case 'link_start': {
      const username = await ensureBot()
      const token = randomToken(24)
      await db.from('kitty_link_tokens').delete().eq('account_id', acc.id).is('used_at', null)
      await db.from('kitty_link_tokens').insert({ token_hash: await sha256(token), account_id: acc.id, expires_at: new Date(Date.now() + LINK_TTL_MIN * 60_000).toISOString() })
      return json({ url: `https://t.me/${username}?start=${token}`, expiresInMin: LINK_TTL_MIN })
    }

    case 'settings': {
      const patch: Record<string, unknown> = {}
      for (const [k, col] of [['autoBackup', 'auto_backup'], ['autoMessages', 'auto_messages'], ['dailyStats', 'daily_stats']] as const) {
        if (typeof body[k] === 'boolean') patch[col] = body[k]
      }
      if (typeof body.dailyTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.dailyTime)) patch.daily_time = body.dailyTime
      if (typeof body.tz === 'string' && body.tz.length < 64) { try { localParts(body.tz); patch.tz = body.tz } catch { /* ignore a bad zone */ } }
      if (Object.keys(patch).length) await db.from('kitty_accounts').update(patch).eq('id', acc.id)
      return json(await status(acc.id))
    }

    case 'unlink': {
      const { data: a } = await db.from('kitty_accounts').select('tg_chat_id').eq('id', acc.id).single()
      if (a?.tg_chat_id) await sendText(a.tg_chat_id, 'Telegram від’єднано в застосунку Kitty.')
      await db.from('kitty_accounts').update({ tg_chat_id: null, tg_name: null, linked_at: null }).eq('id', acc.id)
      await db.from('kitty_outbox').update({ status: 'skipped', last_error: 'Від’єднано' }).eq('account_id', acc.id).eq('status', 'pending')
      return json(await status(acc.id))
    }

    case 'test': {
      const { data: a } = await db.from('kitty_accounts').select('tg_chat_id').eq('id', acc.id).single()
      if (!a?.tg_chat_id) return json({ error: 'Telegram ще не підключено.' }, 400)
      const r = await sendText(a.tg_chat_id, 'Тестове повідомлення від Kitty. Усе працює.')
      if (!r.ok) return json({ error: `Telegram не прийняв повідомлення: ${r.description ?? r.status}` }, 502)
      return json({ ok: true })
    }

    case 'stats': {
      const { data: a } = await db.from('kitty_accounts').select('tg_chat_id').eq('id', acc.id).single()
      if (!a?.tg_chat_id) return json({ error: 'Telegram ще не підключено.' }, 400)
      await enqueue(acc.id, { kind: 'text', text: await statsFor(acc.id) }, `stats:${acc.id}:${crypto.randomUUID()}`)
      await processOutbox(5)
      return json(await status(acc.id))
    }

    // The app reports a change: the current summary, optionally a full backup, optionally change notes.
    case 'push': {
      const clientId = String(body.clientId ?? '')
      if (!/^[\w-]{8,64}$/.test(clientId)) return json({ error: 'clientId' }, 400)
      const { data: a } = await db.from('kitty_accounts').select('tg_chat_id, auto_backup, auto_messages, last_backup_hash').eq('id', acc.id).single()
      if (!a) throw new Error('Акаунт не знайдено')
      const now = new Date().toISOString()
      if (body.summary && typeof body.summary === 'object') await db.from('kitty_accounts').update({ summary: body.summary, summary_at: now }).eq('id', acc.id)
      let backedUp = false
      const b = body.backup
      if (b && typeof b === 'object' && b.app === 'kitty-finance-diary' && b.data && (a.auto_backup || body.manual === true)) {
        const content = { ...b, owner: acc.id }
        const hash = await sha256(JSON.stringify(b.data))
        if (hash !== a.last_backup_hash || body.manual === true) {
          const filename = String(body.filename ?? '').replace(/[^\w.-]/g, '').slice(0, 80) || `kitty-backup-${now.slice(0, 16).replace(/[:T]/g, '-')}.json`
          // unique(account_id, client_id): the same push retried by the app never makes a second copy.
          const { data: row, error } = await db.from('kitty_backups').upsert({ account_id: acc.id, client_id: clientId, content_hash: hash, filename, content }, { onConflict: 'account_id,client_id', ignoreDuplicates: true }).select('id').maybeSingle()
          if (error) throw error
          if (row) {
            backedUp = true
            await db.from('kitty_accounts').update({ last_backup_at: now, last_backup_hash: hash }).eq('id', acc.id)
            if (a.tg_chat_id) await enqueue(acc.id, { kind: 'document', backupId: row.id, text: `Резервна копія Kitty\n${String(body.caption ?? '')}`.trim() }, `backup:${acc.id}:${clientId}`)
            // Keep the newest copies on the server too, so Telegram is never the only place.
            const { data: old } = await db.from('kitty_backups').select('id').eq('account_id', acc.id).order('created_at', { ascending: false }).range(KEEP_BACKUPS, KEEP_BACKUPS + 200)
            if (old?.length) await db.from('kitty_backups').delete().in('id', old.map((o) => o.id))
          }
        }
      }
      if (a.tg_chat_id && a.auto_messages && Array.isArray(body.notes)) {
        const notes = body.notes.filter((n: unknown) => typeof n === 'string' && n.length).slice(0, 10)
        if (notes.length) await enqueue(acc.id, { kind: 'text', text: notes.join('\n').slice(0, 3500) }, `notes:${acc.id}:${clientId}`)
      }
      // @ts-ignore EdgeRuntime exists on Supabase
      if (a.tg_chat_id) EdgeRuntime.waitUntil(processOutbox(10))
      return json({ ok: true, backedUp, ...(await status(acc.id)) })
    }

    case 'latest_backup': {
      const { data: b } = await db.from('kitty_backups').select('filename, created_at, content').eq('account_id', acc.id).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (!b) return json({ error: 'На сервері ще немає резервних копій.' }, 404)
      return json(b)
    }
  }
  return json({ error: 'Невідома дія' }, 400)
}

// ---------- entry ----------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  try {
    const tgSecret = req.headers.get('x-telegram-bot-api-secret-token')
    if (tgSecret !== null) {
      if (!safeEqual(tgSecret, WEBHOOK_SECRET)) return new Response('forbidden', { status: 403 })
      const update = await req.json()
      // Answer Telegram at once; the work continues in the background.
      // @ts-ignore EdgeRuntime exists on Supabase
      EdgeRuntime.waitUntil(onTelegram(update).then(() => processOutbox(10)).catch((e) => log('error', `webhook: ${e?.message ?? e}`)))
      return new Response('ok')
    }
    const cron = req.headers.get('x-kitty-cron')
    if (cron !== null) {
      if (!safeEqual(cron, CRON_SECRET)) return new Response('forbidden', { status: 403 })
      await dailyReports()
      await processOutbox(50)
      // Housekeeping: old update ids and used tokens.
      await db.from('kitty_tg_updates').delete().lt('received_at', new Date(Date.now() - 3 * 86400_000).toISOString())
      await db.from('kitty_link_tokens').delete().lt('expires_at', new Date(Date.now() - 86400_000).toISOString())
      return json({ ok: true })
    }
    const body = await req.json().catch(() => ({}))
    return await api(req, body)
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    await log('error', `request: ${message}`)
    return json({ error: message }, 500)
  }
})
