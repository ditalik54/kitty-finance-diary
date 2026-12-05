import { useRef, useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { Bow, Button, Modal } from '../../components/ui'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import { fileToAvatar } from '../../lib/image'

/** Choose, replace or remove the personal picture shown in place of the bow logo. */
export function AvatarPicker() {
  const avatar = useStore((s) => s.data.settings.avatar)
  const updateSettings = useStore((s) => s.updateSettings)
  const toast = useUi((s) => s.toast)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      await updateSettings({ avatar: await fileToAvatar(file) })
      toast('Заставку оновлено')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <span className="grid place-items-center w-24 h-24 rounded-[28px] bg-blush-soft overflow-hidden ring-1 ring-line flex-none">
        {avatar ? <img src={avatar} alt="Ваша заставка" className="w-full h-full object-cover" /> : <Bow className="w-14 h-10" />}
      </span>
      <div className="grid gap-2">
        <Button variant="primary" icon={<ImagePlus size={16} />} disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Обробка…' : avatar ? 'Змінити фото' : 'Обрати фото'}
        </Button>
        {avatar && (
          <Button variant="ghost" icon={<Trash2 size={16} />} onClick={() => updateSettings({ avatar: '' }).then(() => toast('Повернуто бантик'))}>
            Прибрати фото
          </Button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <p className="basis-full text-[13px] text-faint">Фото обрізається до квадрата й зберігається лише на цьому пристрої (і в резервній копії).</p>
    </div>
  )
}

export function PictureDialog({ onClose }: { onClose(): void }) {
  return (
    <Modal title="Заставка" onClose={onClose}>
      <div className="pb-3"><AvatarPicker /></div>
    </Modal>
  )
}
