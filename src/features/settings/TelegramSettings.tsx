import { useCallback, useEffect, useRef, useState } from 'react'
import { Send, Link2, Unlink, DatabaseBackup, MessageSquareText, BarChart3, RotateCcw, RefreshCw } from 'lucide-react'
import { Button, Toggle } from '../../components/ui'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import { parseBackup } from '../../domain/backup'
import {
  account, backupNow, cachedStatus, fetchStatus, latestBackup, saveTgSettings, sendStats, sendTest, serverReady, startLink, unlink, type TgStatus,
} from '../../lib/telegram'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'ще не було')

/** Settings → Telegram: link the bot, switches, backups and restore. */
export function TelegramSettings() {
  const { toast, confirm } = useUi()
  const [st, setSt] = useState<TgStatus | null>(cachedStatus)
  const [link, setLink] = useState<{ url: string; until: number } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const poll = useRef<ReturnType<typeof setInterval> | null>(null)

  const refresh = useCallback(async () => {
    try { const s = await fetchStatus(); if (s) setSt(s) } catch { /* offline: keep the last known state */ }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  // While a link is waiting to be opened in Telegram, check every few seconds whether it was used.
  useEffect(() => {
    if (!link) return
    poll.current = setInterval(async () => {
      if (Date.now() > link.until) { setLink(null); return }
      const s = await fetchStatus().catch(() => null)
      if (s?.linked) { setSt(s); setLink(null); toast('Telegram підключено') }
    }, 3000)
    return () => { if (poll.current) clearInterval(poll.current) }
  }, [link, toast])

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name)
    try { await fn() } catch (e) { toast(errorMessage(e), 'error') } finally { setBusy(null) }
  }

  if (!serverReady()) {
    return <p className="text-[13.5px] text-muted">Сервер для бота ще не налаштовано. Щойно його буде створено, тут з'явиться кнопка «Підключити Telegram».</p>
  }

  const linked = !!st?.linked && !!account()

  if (!linked) {
    return (
      <div className="grid gap-3">
        <p className="text-[13.5px]"><span className="font-semibold">Статус:</span> не підключено</p>
        {link ? (
          <>
            <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-full bg-rose text-white font-semibold min-h-11 px-5" data-testid="tg-open">
              <Send size={16} /> Відкрити бота в Telegram
            </a>
            <p className="text-[13px] text-muted">У Telegram натисніть «Start». Посилання одноразове й діє 15 хвилин. Ця сторінка оновиться сама.</p>
            <Button variant="ghost" size="sm" onClick={() => setLink(null)}>Скасувати</Button>
          </>
        ) : (
          <Button variant="primary" icon={<Link2 size={16} />} disabled={busy === 'link'} onClick={() => run('link', async () => {
            const r = await startLink()
            setLink({ url: r.url, until: Date.now() + r.expiresInMin * 60_000 })
          })}>Підключити Telegram</Button>
        )}
        <p className="text-[12.5px] text-muted">Після підключення бот надсилатиме резервну копію файлом JSON після кожної зміни, короткі повідомлення про зміни та статистику звичайним текстом.</p>
      </div>
    )
  }

  const s = st!
  const set = (patch: Parameters<typeof saveTgSettings>[0]) => run('settings', async () => setSt(await saveTgSettings(patch)))

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13.5px]" data-testid="tg-status">
          <span className="font-semibold">Статус:</span> підключено{s.name ? ` (${s.name})` : ''}
          {s.linkedAt && <span className="text-muted"> · з {when(s.linkedAt)}</span>}
        </p>
        <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} aria-label="Оновити статус" onClick={() => void refresh()} />
      </div>
      {!s.botReady && <p className="text-[13px] text-[#c0476a]">На сервері не задано токен бота.</p>}
      {s.lastError && <p className="text-[13px] text-[#c0476a]">Остання помилка Telegram: {s.lastError}</p>}
      {s.pending > 0 && <p className="text-[13px] text-muted">У черзі на відправлення: {s.pending}</p>}

      <Toggle checked={s.autoBackup} onChange={(v) => set({ autoBackup: v })} label="Автоматичні резервні копії" description="JSON-файл у Telegram після кожної зміни" />
      <Toggle checked={s.autoMessages} onChange={(v) => set({ autoMessages: v })} label="Автоматичні повідомлення" description="Короткий текст про кожну зміну" />
      <Toggle checked={s.dailyStats} onChange={(v) => set({ dailyStats: v })} label="Щоденна статистика" description="Баланс і борги звичайним текстом" />
      {s.dailyStats && (
        <label className="flex items-center justify-between gap-3 text-[14px]">
          <span className="font-semibold">Час щоденного звіту</span>
          <input type="time" className="field max-w-[140px]" value={s.dailyTime} onChange={(e) => e.target.value && set({ dailyTime: e.target.value })} aria-label="Час щоденного звіту" />
        </label>
      )}
      <p className="text-[13px] text-muted">
        Остання резервна копія: <span className="font-semibold text-ink">{when(s.lastBackupAt)}</span>
        <br />Остання синхронізація: {when(s.lastSyncAt)}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" icon={<DatabaseBackup size={15} />} disabled={!!busy} onClick={() => run('backup', async () => {
          setSt(await backupNow(useStore.getState().data))
          toast('Резервну копію створено й надіслано в Telegram')
        })}>Створити резервну копію зараз</Button>
        <Button size="sm" variant="soft" icon={<MessageSquareText size={15} />} disabled={!!busy} onClick={() => run('test', async () => {
          await sendTest()
          toast('Тестове повідомлення надіслано')
        })}>Надіслати тестове повідомлення</Button>
        <Button size="sm" variant="soft" icon={<BarChart3 size={15} />} disabled={!!busy} onClick={() => run('stats', async () => {
          setSt(await sendStats(useStore.getState().data))
          toast('Статистику надіслано')
        })}>Надіслати статистику</Button>
        <Button size="sm" variant="soft" icon={<RotateCcw size={15} />} disabled={!!busy} onClick={() => run('restore', async () => {
          const b = await latestBackup()
          const data = parseBackup(JSON.stringify(b.content))
          const ok = await confirm({
            title: 'Відновити з останньої копії?',
            message: `Копія від ${when(b.created_at)}: транзакцій ${data.transactions.length}, боргів ${data.debts.length}, категорій ${data.categories.length}. Усе, що зараз є в щоденнику на цьому пристрої, буде замінено. Цю дію не можна скасувати.`,
            confirmLabel: 'Так, відновити',
            danger: true,
          })
          if (!ok) return
          await useStore.getState().restore(data)
          toast('Дані відновлено з резервної копії')
        })}>Відновити з останньої копії</Button>
        <Button size="sm" variant="outline" icon={<Unlink size={15} />} disabled={!!busy} onClick={() => run('unlink', async () => {
          if (!(await confirm({ title: 'Від’єднати Telegram?', message: 'Бот більше не надсилатиме копій і повідомлень. Копії, що вже є в Telegram, залишаться.', confirmLabel: 'Від’єднати', danger: true }))) return
          setSt(await unlink())
          toast('Telegram від’єднано')
        })}>Від'єднати Telegram</Button>
      </div>
      <p className="text-[12.5px] text-muted">Файл копії з Telegram можна також відновити кнопкою «Відновити з резервної копії» в цих Налаштуваннях: збережіть його в «Файли» і виберіть.</p>
    </div>
  )
}
