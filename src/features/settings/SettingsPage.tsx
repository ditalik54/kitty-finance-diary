import { ProtectionSettings } from '../protection/Lock'
import { TelegramSettings } from './TelegramSettings'
import { playMemeSound, setSoundEnabled, soundEnabled } from '../../lib/meowSound'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CloudUpload, Download, FileJson, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react'
import { Button, Card, Field, PageHeader, Segmented, Toggle, useFmt } from '../../components/ui'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import { parseAmount, toMoney, toRate, validateAmount, validateRate } from '../../lib/money'
import { historyCsv, makeBackup, parseBackup } from '../../domain/backup'
import { saveFile } from '../../storage/cloud'
import { today } from '../../lib/dates'
import type { Currency, DisplayRateSource, Settings, ThemeMode } from '../../domain/types'
import { CategoryList } from './CategoryManager'
import { AvatarPicker } from './PictureDialog'

function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="font-display text-[22px] font-semibold">{title}</h2>
      {text && <p className="text-[13.5px] text-muted mt-0.5 mb-4">{text}</p>}
      <div className={text ? '' : 'mt-3'}>{children}</div>
    </Card>
  )
}

export function SettingsPage() {
  const data = useStore((s) => s.data)
  const storageKind = useStore((s) => s.storageKind)
  const sync = useStore((s) => s.sync)
  const st = useStore.getState()
  const { toast, confirm } = useUi()
  const f = useFmt()
  const s = data.settings
  const [usd, setUsd] = useState(s.rates.USD)
  const [eur, setEur] = useState(s.rates.EUR)
  const [budget, setBudget] = useState(s.monthlyBudget)
  const live = useStore((st) => st.live)
  useEffect(() => { setUsd(s.rates.USD); setEur(s.rates.EUR) }, [s.rates.USD, s.rates.EUR])
  const fileRef = useRef<HTMLInputElement>(null)
  // Private sync needs the Claude artifact runtime; hide it on a plain website.
  const inClaude = typeof (window as unknown as { claude?: unknown }).claude !== 'undefined' || /claude/i.test(location.hostname)

  const set = async (patch: Partial<Settings>, msg = 'Збережено') => {
    try {
      await st.updateSettings(patch)
      toast(msg)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const saveRates = () => {
    const e = validateRate(usd) || validateRate(eur)
    if (e) return toast(e, 'error')
    void set({ rates: { USD: toRate(parseAmount(usd)!), EUR: toRate(parseAmount(eur)!) }, autoRates: false, ratesDate: '' }, 'Курси збережено. Автооновлення вимкнено.')
  }
  const saveBudget = () => {
    if (budget.trim() === '') return void set({ monthlyBudget: '' }, 'Бюджет прибрано')
    const e = validateAmount(budget)
    if (e) return toast(e, 'error')
    void set({ monthlyBudget: toMoney(parseAmount(budget)!) }, 'Місячний бюджет збережено')
  }

  const exportFile = async (kind: 'csv' | 'json') => {
    try {
      const r =
        kind === 'csv'
          ? await saveFile(`kitty-finance-history-${today()}.csv`, historyCsv(data), 'text/csv')
          : await saveFile(`kitty-finance-backup-${today()}.json`, JSON.stringify(makeBackup(data), null, 2), 'application/json')
      if (r === 'saved') toast(kind === 'csv' ? 'CSV експортовано' : 'Резервну копію збережено')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const onRestoreFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const restored = parseBackup(await file.text())
      const ok = await confirm({
        title: 'Відновити цю резервну копію?',
        message: `Вона містить транзакцій: ${restored.transactions.length}, боргів: ${restored.debts.length}, категорій: ${restored.categories.length}. Усе, що зараз є в щоденнику, буде замінено.`,
        confirmLabel: 'Замінити та відновити',
        danger: true,
      })
      if (!ok) return
      await st.restore(restored)
      toast('Резервну копію відновлено')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const erase = async () => {
    const ok = await confirm({ title: 'Стерти всі дані?', message: 'Усі гаманці, транзакції, обміни, борги та власні категорії буде видалено з цього пристрою. Спершу завантажте резервну копію, якщо вони можуть знадобитися.', confirmLabel: 'Стерти все', danger: true })
    if (!ok) return
    try {
      await st.eraseAll()
      toast('Усі дані стерто')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const empty = !data.transactions.length && !data.debts.length
  const storageText =
    storageKind === 'indexeddb'
      ? 'Зберігається в базі IndexedDB цього браузера. Дані залишаються після оновлення чи закриття браузера.'
      : storageKind === 'localstorage'
        ? 'IndexedDB тут заблоковано, тому щоденник зберігається в локальному сховищі браузера.'
        : 'Цей браузер блокує сховище, тому дані зберігаються лише до закриття сторінки. Завантажте резервну копію перед виходом.'

  return (
    <div>
      <PageHeader title="Налаштування" subtitle="Параметри, курси, категорії та ваші дані." />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        <div className="grid gap-5">
          <Section title="Захист від випадкових змін" text="Щоб ніщо не додалося й не змінилося випадково.">
            <ProtectionSettings />
          </Section>
          <Section title="Telegram" text="Ваш власний бот: резервні копії, повідомлення та статистика у вашому Telegram. Без сервера.">
            <TelegramSettings />
          </Section>
          <Section title="Меми та звуки" text="Котики й мавпочка вискакують, коли записуєте зарплату, борг чи погашення.">
            <MemeSoundToggle />
          </Section>
          <Section title="Відображення" text="Як показуються суми та загальний баланс.">
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-muted">Валюта загального балансу</span>
                <Segmented ariaLabel="Валюта загального балансу" value={s.dashboardCurrency} onChange={(c: Currency) => void set({ dashboardCurrency: c })} options={(['PLN', 'USD', 'EUR'] as const).map((c) => ({ value: c, label: c }))} />
              </div>
              <div className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-muted">Позначення валют</span>
                <Segmented ariaLabel="Позначення валют" value={s.currencyStyle} onChange={(v) => void set({ currencyStyle: v })} options={[{ value: 'symbol', label: 'Символи (zł, $, €)' }, { value: 'code', label: 'Коди (PLN, USD)' }]} />
              </div>
              <Field label="Формат чисел" hint={`Приклад: ${f.money('1980.5', 'PLN')}`}>
                {(id) => (
                  <select id={id} className="field" value={s.locale} onChange={(e) => void set({ locale: e.target.value as Settings['locale'] })}>
                    <option value="uk-UA">Український (1 980,50)</option>
                    <option value="pl-PL">Польський (1 980,50)</option>
                    <option value="en-GB">Британський (1,980.50)</option>
                    <option value="en-US">Американський (1,980.50)</option>
                  </select>
                )}
              </Field>
            </div>
          </Section>

          <Section title="Курси валют" text="Курси в PLN за 1 одиницю. Використовуються для загального балансу та як типові значення у формах.">
            <Toggle
              label="Курси НБП в реальному часі"
              description="Офіційні курси Національного банку Польщі. Оновлюються автоматично при відкритті та кожні 30 хвилин. НБП публікує нові курси щоробочого дня близько 12:00."
              checked={s.autoRates}
              onChange={(v) => void set({ autoRates: v }, v ? 'Автооновлення курсів увімкнено' : 'Автооновлення курсів вимкнено')}
            />
            {s.autoRates && (
              <div className="mt-2 mb-4 rounded-2xl bg-surface-2 p-3 text-[13.5px] flex flex-wrap items-center justify-between gap-2">
                <span className={live.status === 'error' ? 'text-[#c0476a]' : 'text-muted'}>
                  {live.status === 'loading' ? 'Оновлення…' : live.status === 'error' ? live.message : s.ratesDate ? `Курс НБП на ${f.date(s.ratesDate)}` : 'Курси ще не завантажено'}
                </span>
                <Button size="sm" variant="soft" icon={<RefreshCw size={14} />} disabled={live.status === 'loading'} onClick={() => void st.refreshRates()}>Оновити</Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="1 USD у PLN">{(id) => <input id={id} className="field num disabled:opacity-60" disabled={s.autoRates} inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} />}</Field>
              <Field label="1 EUR у PLN">{(id) => <input id={id} className="field num disabled:opacity-60" disabled={s.autoRates} inputMode="decimal" value={eur} onChange={(e) => setEur(e.target.value)} />}</Field>
            </div>
            <Field className="mt-3" label="Курс для загального балансу">
              {(id) => (
                <select id={id} className="field" value={s.displayRateSource} onChange={(e) => void set({ displayRateSource: e.target.value as DisplayRateSource })}>
                  <option value="manual">Поточні курси (НБП або ручні)</option>
                  <option value="average">Середній курс купівлі з моїх обмінів</option>
                  <option value="last">Останній курс із журналу обмінів</option>
                </select>
              )}
            </Field>
            {!s.autoRates && <Button className="mt-4" variant="primary" onClick={saveRates}>Зберегти курси</Button>}
            {s.autoRates && <p className="mt-3 text-[13px] text-faint">Щоб ввести курси вручну, вимкніть автооновлення.</p>}
          </Section>

          <Section title="Місячний бюджет" text="Ліміт витрат у PLN на кожен календарний місяць. Залиште порожнім, щоб приховати.">
            <div className="flex gap-2 items-end">
              <Field className="flex-1" label="Бюджет (PLN)">{(id) => <input id={id} className="field num" inputMode="decimal" placeholder="напр. 4500" value={budget} onChange={(e) => setBudget(e.target.value)} />}</Field>
              <Button variant="primary" onClick={saveBudget}>Зберегти</Button>
            </div>
          </Section>

          <Section title="Заставка" text="Ваше фото замість бантика в кутку застосунку.">
            <AvatarPicker />
          </Section>

          <Section title="Тема">
            <div className="grid gap-3">
              <Segmented ariaLabel="Тема" value={s.theme} onChange={(t: ThemeMode) => void set({ theme: t }, 'Тему оновлено')} options={[{ value: 'light', label: 'Рум’янець' }, { value: 'dark', label: 'Нічна троянда' }, { value: 'system', label: 'Як на пристрої' }]} />
              <Toggle label="Банти та перлини" description="Невеликі декоративні деталі на картках" checked={s.decorations} onChange={(v) => void set({ decorations: v })} />
            </div>
          </Section>
        </div>

        <div className="grid gap-5">
          <Section title="Категорії витрат і доходів" text="Перейменовуйте, змінюйте колір, додавайте чи видаляйте. Записи з видаленої категорії переходять в «Інше».">
            <CategoryList />
          </Section>

          <Section title="Ваші дані" text={storageText}>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="soft" icon={<Download size={16} />} onClick={() => void exportFile('csv')}>Експорт історії (CSV)</Button>
              <Button variant="soft" icon={<FileJson size={16} />} onClick={() => void exportFile('json')}>Завантажити повну резервну копію</Button>
              <Button variant="outline" icon={<Upload size={16} />} onClick={() => fileRef.current?.click()}>Відновити з резервної копії</Button>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void onRestoreFile(e.target.files?.[0])} />
              <Button variant="danger" icon={<Trash2 size={16} />} onClick={() => void erase()}>Стерти всі дані</Button>
            </div>
            <div className="mt-5 pt-4 border-t border-line">
              {s.demoMode ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13.5px] text-muted">Демо-режим увімкнено: у щоденнику зразкові дані.</p>
                  <Button variant="outline" onClick={async () => { if (await confirm({ title: 'Вийти з демо-режиму?', message: 'Зразкові дані буде стерто, і ви почнете з порожнього щоденника.', confirmLabel: 'Стерти зразкові дані' })) await st.exitDemo().then(() => toast('Демо-дані видалено')) }}>Вийти з демо</Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13.5px] text-muted">Хочете спершу роздивитися? Завантажте позначені зразкові дані.</p>
                  <Button variant="outline" icon={<Sparkles size={16} />} disabled={!empty} onClick={() => st.loadDemo().then(() => toast('Демо-дані завантажено'), (e) => toast(errorMessage(e), 'error'))}>Спробувати демо</Button>
                </div>
              )}
            </div>
          </Section>

          {inClaude && (
          <Section title="Синхронізація між пристроями" text="Типово вимкнено. Жодні дані про ваші фінанси не залишають цей пристрій, доки ви це не ввімкнете.">
            <Toggle
              label="Приватна синхронізація"
              description="Зберігає копію у вашому приватному сховищі Claude, доступному лише вам, щоб iPhone і комп’ютер показували той самий щоденник. Працює, коли щоденник відкрито на claude.ai."
              checked={s.cloudSync}
              onChange={(v) => void (v ? st.enableSync() : st.disableSync())}
            />
            {sync.status !== 'off' && (
              <div className="mt-3 rounded-2xl bg-surface-2 p-4 text-[13.5px] grid gap-2">
                <p>
                  <b>Стан:</b> {sync.status === 'syncing' ? 'Синхронізація…' : sync.message || sync.status}
                  {sync.lastSyncedAt ? <span className="text-muted"> · остання синхронізація {new Date(sync.lastSyncedAt).toLocaleString(f.locale)}</span> : null}
                </p>
                {sync.status === 'conflict' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" icon={<CloudUpload size={15} />} onClick={() => void st.enableSync('push')}>Залишити дані цього пристрою</Button>
                    <Button size="sm" variant="soft" icon={<Download size={15} />} onClick={async () => { if (await confirm({ title: 'Використати хмарну копію?', message: 'Щоденник на цьому пристрої буде замінено копією з іншого пристрою.', confirmLabel: 'Використати хмарну копію', danger: true })) await st.enableSync('pull') }}>Використати хмарну копію</Button>
                  </div>
                ) : s.cloudSync ? (
                  <Button size="sm" variant="soft" className="justify-self-start" icon={<RefreshCw size={15} />} onClick={() => void st.syncNow()}>Синхронізувати зараз</Button>
                ) : null}
              </div>
            )}
          </Section>
          )}
        </div>
      </div>
    </div>
  )
}

function MemeSoundToggle() {
  const [on, setOn] = useState(soundEnabled)
  return (
    <div className="grid gap-2">
      <Toggle
        checked={on}
        onChange={(v) => { setSoundEnabled(v); setOn(v); if (v) playMemeSound('salary') }}
        label="Звуки котиків"
        description="Грають на повну гучність. Гучність телефона задається його кнопками."
      />
      <div className="flex flex-wrap gap-2">
        {([['salary', 'Зарплата'], ['debt', 'Новий борг'], ['repay', 'Погашення']] as const).map(([k, l]) => (
          <Button key={k} size="sm" variant="soft" disabled={!on} onClick={() => playMemeSound(k)}>▶ {l}</Button>
        ))}
      </div>
    </div>
  )
}
