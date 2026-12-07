import { useEffect, useState } from 'react'
import { Send, Link2, Unlink, DatabaseBackup, MessageSquareText, BarChart3, RotateCcw, KeyRound } from 'lucide-react'
import { Button, Toggle } from '../../components/ui'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import {
  backupNow, conf, forgetBot, isLinked, latestBackupFromTelegram, onConfChange, pollUpdates, queueSize, saveTgSettings,
  sendStatsNow, sendTest, setToken, startLink, unlink, type TgConf,
} from '../../lib/telegram'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'ще не було')

/** Settings → Telegram: your own bot, linked to your chat, with backups, notes and reports. No server. */
export function TelegramSettings() {
  const { toast, confirm } = useUi()
  const [c, setC] = useState<TgConf>(conf)
  const [token, setTokenText] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => onConfChange(setC), [])

  // While a link is waiting, check every few seconds whether Start was pressed in Telegram.
  const waiting = !!c.link && c.chatId === null
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(async () => {
      if (conf().link && Date.now() > conf().link!.until) { clearInterval(t); return }
      const next = await pollUpdates().catch(() => null)
      if (next && next.chatId !== null) toast('Telegram підключено')
    }, 3000)
    return () => clearInterval(t)
  }, [waiting, toast])

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name)
    try { await fn() } catch (e) { toast(errorMessage(e), 'error') } finally { setBusy(null) }
  }

  // Step 1: the person's own bot.
  if (!c.token) {
    return (
      <div className="grid gap-3">
        <p className="text-[13.5px]"><span className="font-semibold">Статус:</span> не підключено</p>
        <ol className="text-[13px] text-muted grid gap-1 list-decimal pl-5">
          <li>Відкрийте в Telegram <a className="text-rose font-semibold" href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> і надішліть /newbot.</li>
          <li>Придумайте назву й логін, що закінчується на bot.</li>
          <li>Скопіюйте токен, який надішле BotFather, і вставте сюди.</li>
        </ol>
        <input className="field" placeholder="123456789:AAE…" value={token} onChange={(e) => setTokenText(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Токен бота" />
        <Button variant="primary" icon={<KeyRound size={16} />} disabled={!token.trim() || busy === 'token'} onClick={() => run('token', async () => {
          await setToken(token)
          setTokenText('')
          toast('Бота знайдено')
        })}>Зберегти токен</Button>
        <p className="text-[12.5px] text-muted">Токен зберігається тільки на цьому пристрої. Його немає в резервних копіях, і він нікуди не надсилається, крім самого Telegram.</p>
      </div>
    )
  }

  // Step 2: link the chat with a one-time code.
  if (!isLinked()) {
    const url = c.link && Date.now() < c.link.until ? `https://t.me/${c.botUsername}?start=${c.link.code}` : null
    return (
      <div className="grid gap-3">
        <p className="text-[13.5px]"><span className="font-semibold">Статус:</span> бот @{c.botUsername} знайдено, чат ще не підключено</p>
        {url ? (
          <>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-full bg-rose text-white font-semibold min-h-11 px-5" data-testid="tg-open">
              <Send size={16} /> Відкрити бота в Telegram
            </a>
            <p className="text-[13px] text-muted">У Telegram натисніть «Start», потім поверніться сюди. Посилання одноразове й діє 15 хвилин.</p>
          </>
        ) : (
          <Button variant="primary" icon={<Link2 size={16} />} onClick={() => { startLink(); setC(conf()) }}>Підключити Telegram</Button>
        )}
        {c.lastError && <p className="text-[13px] text-[#c0476a]">{c.lastError}</p>}
        <Button variant="ghost" size="sm" onClick={() => setC(forgetBot())}>Використати іншого бота</Button>
      </div>
    )
  }

  const set = (patch: Parameters<typeof saveTgSettings>[0]) => setC(saveTgSettings(patch))
  const queued = queueSize()

  return (
    <div className="grid gap-3">
      <p className="text-[13.5px]" data-testid="tg-status">
        <span className="font-semibold">Статус:</span> підключено{c.name ? ` (${c.name})` : ''} · @{c.botUsername}
        {c.linkedAt && <span className="text-muted"> · з {when(c.linkedAt)}</span>}
      </p>
      {c.lastError && <p className="text-[13px] text-[#c0476a]">Остання помилка Telegram: {c.lastError}</p>}
      {queued > 0 && <p className="text-[13px] text-muted">Чекає на відправлення: {queued}. Надішлеться, щойно буде зв’язок.</p>}

      <Toggle checked={c.autoBackup} onChange={(v) => set({ autoBackup: v })} label="Автоматичні резервні копії" description="JSON-файл у Telegram після кожної зміни" />
      <Toggle checked={c.autoMessages} onChange={(v) => set({ autoMessages: v })} label="Автоматичні повідомлення" description="Короткий текст про кожну зміну" />
      <Toggle checked={c.statsOnChange} onChange={(v) => set({ statsOnChange: v })} label="Статистика після кожної зміни" description="Разом із резервною копією, звичайним текстом" />
      <Toggle checked={c.dailyStats} onChange={(v) => set({ dailyStats: v })} label="Щоденна статистика" description="Баланс і борги звичайним текстом" />
      {c.dailyStats && (
        <>
          <label className="flex items-center justify-between gap-3 text-[14px]">
            <span className="font-semibold">Час щоденного звіту</span>
            <input type="time" className="field max-w-[140px]" value={c.dailyTime} onChange={(e) => e.target.value && set({ dailyTime: e.target.value })} aria-label="Час щоденного звіту" />
          </label>
          <p className="text-[12.5px] text-muted">Без сервера звіт надсилає сам застосунок: у вибраний час, якщо Kitty відкрита, або щойно ви її відкриєте після цього часу.</p>
        </>
      )}
      <p className="text-[13px] text-muted">
        Остання резервна копія: <span className="font-semibold text-ink">{when(c.lastBackupAt)}</span>
        <br />Остання синхронізація: {when(c.lastSyncAt)}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" icon={<DatabaseBackup size={15} />} disabled={!!busy} onClick={() => run('backup', async () => {
          await backupNow(useStore.getState().data)
          toast('Резервну копію надіслано в Telegram')
        })}>Створити резервну копію зараз</Button>
        <Button size="sm" variant="soft" icon={<MessageSquareText size={15} />} disabled={!!busy} onClick={() => run('test', async () => {
          await sendTest()
          toast('Тестове повідомлення надіслано')
        })}>Надіслати тестове повідомлення</Button>
        <Button size="sm" variant="soft" icon={<BarChart3 size={15} />} disabled={!!busy} onClick={() => run('stats', async () => {
          await sendStatsNow(useStore.getState().data)
          toast('Статистику надіслано')
        })}>Надіслати статистику</Button>
        <Button size="sm" variant="soft" icon={<RotateCcw size={15} />} disabled={!!busy} onClick={() => run('restore', async () => {
          const b = await latestBackupFromTelegram()
          const ok = await confirm({
            title: 'Відновити з останньої копії в Telegram?',
            message: `Копія від ${when(b.createdAt || null)}: транзакцій ${b.data.transactions.length}, боргів ${b.data.debts.length}, категорій ${b.data.categories.length}. Усе, що зараз є в щоденнику на цьому пристрої, буде замінено. Цю дію не можна скасувати.`,
            confirmLabel: 'Так, відновити',
            danger: true,
          })
          if (!ok) return
          await useStore.getState().restore(b.data)
          toast('Дані відновлено з резервної копії')
        })}>Відновити з останньої копії</Button>
        <Button size="sm" variant="outline" icon={<Unlink size={15} />} disabled={!!busy} onClick={() => run('unlink', async () => {
          if (!(await confirm({ title: 'Від’єднати Telegram?', message: 'Бот більше не надсилатиме копій і повідомлень. Копії, що вже є в Telegram, залишаться.', confirmLabel: 'Від’єднати', danger: true }))) return
          setC(await unlink())
          toast('Telegram від’єднано')
        })}>Від'єднати Telegram</Button>
      </div>
      <p className="text-[12.5px] text-muted">Будь-який файл копії з Telegram можна також відновити кнопкою «Відновити з резервної копії» в цих Налаштуваннях: збережіть його в «Файли» і виберіть.</p>
    </div>
  )
}
