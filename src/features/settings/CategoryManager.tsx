import { useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Button, IconButton, Modal, Segmented, cx } from '../../components/ui'
import { useStore } from '../../state/store'
import { errorMessage, useUi } from '../../state/ui'
import { CATEGORY_COLORS } from '../../domain/defaults'
import type { Category, CategoryType } from '../../domain/types'

export function CategoryList() {
  const cats = useStore((s) => s.data.categories)
  const txs = useStore((s) => s.data.transactions)
  const { saveCategory, deleteCategory } = useStore.getState()
  const { confirm, toast } = useUi()
  const [type, setType] = useState<CategoryType>('expense')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState(CATEGORY_COLORS[0])
  const [newName, setNewName] = useState('')
  const [newColor, setNewColor] = useState(CATEGORY_COLORS[2])

  const list = cats.filter((c) => c.type === type).sort((a, b) => a.createdAt - b.createdAt)
  const usage = (id: string) => txs.filter((t) => (t.kind === 'income' || t.kind === 'expense') && t.categoryId === id).length
  const dup = (n: string, except?: string) => cats.some((c) => c.type === type && c.id !== except && c.name.trim().toLowerCase() === n.trim().toLowerCase())

  const add = async () => {
    const n = newName.trim()
    if (!n) return toast('Введіть назву категорії', 'error')
    if (dup(n)) return toast('Така категорія вже існує', 'error')
    try {
      await saveCategory({ id: crypto.randomUUID(), name: n, type, color: newColor, createdAt: Date.now() })
      setNewName('')
      toast('Категорію додано')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const saveEdit = async (c: Category) => {
    const n = name.trim()
    if (!n) return toast('Введіть назву категорії', 'error')
    if (dup(n, c.id)) return toast('Така категорія вже існує', 'error')
    try {
      await saveCategory({ ...c, name: n, color })
      setEditing(null)
      toast('Категорію збережено')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const del = async (c: Category) => {
    const n = usage(c.id)
    const fallback = cats.find((x) => x.type === c.type && x.isFallback)
    const ok = await confirm({
      title: `Видалити «${c.name}»?`,
      message: n ? `Записи (${n}) буде перенесено в «${fallback?.name ?? 'Інше'}». Суми не змінюються.` : 'Ця категорія не використовується в жодному записі.',
      confirmLabel: 'Видалити категорію',
      danger: true,
    })
    if (!ok) return
    try {
      await deleteCategory(c.id)
      toast('Категорію видалено')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const Swatches = ({ value, onPick }: { value: string; onPick(c: string): void }) => (
    <div className="flex flex-wrap gap-1.5">
      {CATEGORY_COLORS.map((c) => (
        <button key={c} type="button" aria-label={`Колір ${c}`} onClick={() => onPick(c)} className={cx('w-7 h-7 rounded-full border-2', value === c ? 'border-ink' : 'border-transparent')} style={{ background: c }} />
      ))}
    </div>
  )

  return (
    <div className="grid gap-4">
      <Segmented ariaLabel="Тип категорії" value={type} onChange={(t) => { setType(t); setEditing(null) }} options={[{ value: 'expense', label: 'Витрати' }, { value: 'income', label: 'Доходи' }]} />
      <ul className="grid gap-1">
        {list.map((c) => (
          <li key={c.id} className="rounded-2xl border border-line px-3 py-2">
            {editing === c.id ? (
              <div className="grid gap-2">
                <div className="flex gap-2">
                  <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Назва категорії" />
                  <IconButton label="Зберегти" onClick={() => void saveEdit(c)}><Check size={18} /></IconButton>
                  <IconButton label="Скасувати" onClick={() => setEditing(null)}><X size={18} /></IconButton>
                </div>
                <Swatches value={color} onPick={setColor} />
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <span className="w-3 h-3 rounded-full flex-none" style={{ background: c.color }} />
                <span className="flex-1 font-semibold text-[14.5px] truncate">{c.name}</span>
                <span className="text-[12.5px] text-faint num">{usage(c.id) || ''}</span>
                <IconButton label={`Редагувати ${c.name}`} onClick={() => { setEditing(c.id); setName(c.name); setColor(c.color) }}><Pencil size={16} /></IconButton>
                {!c.isFallback && <IconButton label={`Видалити ${c.name}`} onClick={() => void del(c)}><Trash2 size={16} /></IconButton>}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="grid gap-2 rounded-2xl bg-surface-2 p-3">
        <div className="flex gap-2">
          <input className="field" placeholder={type === 'expense' ? 'Нова категорія витрат' : 'Нова категорія доходів'} value={newName} maxLength={40} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }} aria-label="Назва нової категорії" />
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => void add()}>Додати</Button>
        </div>
        <Swatches value={newColor} onPick={setNewColor} />
      </div>
    </div>
  )
}

export function CategoryManager({ onClose }: { onClose(): void }) {
  return (
    <Modal title="Категорії" onClose={onClose}>
      <CategoryList />
    </Modal>
  )
}
