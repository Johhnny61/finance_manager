/**
 * Карта файла:
 * - CategoriesSheet — шторка управления категориями: создание, изменение, удаление
 */

import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { usePresence } from '@/shared/lib/usePresence'
import type { MoneyKind } from '@/shared/model/database'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog'
import { SegmentedControl } from '@/shared/ui/SegmentedControl'
import { SkeletonBlock } from '@/shared/ui/Skeleton'
import { categoryService, filterCategoriesByType } from '../api/categoryService'
import { useCategories } from '../api/useCategories'
import type { Category } from '../model/types'
import { CategoryFormSheet } from './CategoryFormSheet'
import { CategoryIcon } from './CategoryIcon'

interface CategoriesSheetProps {
  open: boolean
  initialKind?: MoneyKind
  onClose: () => void
  zIndexClassName?: string
}

const KIND_OPTIONS: ReadonlyArray<{ value: MoneyKind; label: string }> = [
  { value: 'expense', label: 'Расходы' },
  { value: 'income', label: 'Приходы' },
]

export function CategoriesSheet(props: CategoriesSheetProps) {
  const present = usePresence(props.open)

  if (!present) {
    return null
  }

  return <CategoriesSheetContent {...props} />
}

function CategoriesSheetContent({
  open,
  initialKind = 'expense',
  onClose,
  zIndexClassName = 'z-[60]',
}: CategoriesSheetProps) {
  const { categories, loading, refresh } = useCategories()
  const [kind, setKind] = useState<MoneyKind>(initialKind)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)
  const [deleting, setDeleting] = useState<Category | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [error, setError] = useState('')

  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setKind(initialKind)
      setFormOpen(false)
      setEditing(null)
      setDeleting(null)
      setDeleteOpen(false)
      setDeleteBusy(false)
      setError('')
    }
  }

  const visible = filterCategoriesByType(categories, kind)

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  const openEdit = (category: Category) => {
    setEditing(category)
    setFormOpen(true)
  }

  const closeForm = () => {
    setFormOpen(false)
  }

  const openDelete = (category: Category) => {
    setDeleting(category)
    setDeleteOpen(true)
  }

  const closeDelete = () => {
    if (!deleteBusy) {
      setDeleteOpen(false)
    }
  }

  const confirmDelete = async () => {
    if (!deleting || deleteBusy) {
      return
    }
    setDeleteBusy(true)
    setError('')
    try {
      await categoryService.remove(deleting.id)
      setDeleteOpen(false)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Не удалось удалить категорию')
      setDeleteOpen(false)
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <BottomSheet
      open={open}
      title="Категории"
      onClose={onClose}
      zIndexClassName={zIndexClassName}
      maxHeight="82dvh"
      contentClassName="flex flex-col overflow-hidden"
    >
      <div className="shrink-0">
        <SegmentedControl value={kind} onChange={setKind} options={KIND_OPTIONS} />

        <p className="mt-3 text-[12px] leading-relaxed text-zinc-500">
          Системную категорию нельзя изменить напрямую — при редактировании создаётся ваша
          личная копия. При удалении операции переносятся в «Прочее».
        </p>

        {error ? (
          <p
            role="alert"
            className="mt-3 rounded-2xl bg-red-500/10 px-4 py-3 text-[13px] text-red-400"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
        {loading ? (
          <div className="space-y-2" role="status" aria-label="Загрузка категорий">
            {[0, 1, 2, 3].map((index) => (
              <div
                key={index}
                className="flex items-center gap-3 rounded-2xl bg-zinc-800/60 px-3 py-2.5"
              >
                <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <SkeletonBlock className="h-4 w-1/2" />
                  <SkeletonBlock className="h-3 w-1/4" />
                </div>
                <SkeletonBlock className="h-8 w-8 shrink-0 rounded-full" />
                <SkeletonBlock className="h-8 w-8 shrink-0 rounded-full" />
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <p className="rounded-2xl bg-zinc-800/40 px-4 py-8 text-center text-[14px] text-zinc-500">
            Категорий пока нет
          </p>
        ) : (
          <div className="space-y-2">
            {visible.map((category) => (
              <div
                key={category.id}
                className="flex items-center gap-3 rounded-2xl bg-zinc-800/60 px-3 py-2.5"
              >
                <CategoryIcon name={category.icon} color={category.color} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-zinc-100">
                    {category.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    {category.user_id === null ? 'Системная' : 'Личная'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Изменить категорию ${category.name}`}
                  onClick={() => openEdit(category)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-700/70 text-zinc-200 transition-transform duration-150 active:scale-[0.97]"
                >
                  <Pencil size={15} />
                </button>
                <button
                  type="button"
                  aria-label={`Удалить категорию ${category.name}`}
                  onClick={() => openDelete(category)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-400 transition-transform duration-150 active:scale-[0.97]"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 pt-3">
        <Button variant="secondary" onClick={openCreate}>
          <span className="flex items-center justify-center gap-2">
            <Plus size={17} />
            Добавить категорию
          </span>
        </Button>
      </div>

      <CategoryFormSheet
        open={formOpen}
        kind={kind}
        category={editing}
        onClose={closeForm}
        onSaved={(saved) => {
          setKind(
            saved.kind === 'income' ? 'income' : saved.kind === 'expense' ? 'expense' : kind,
          )
          void refresh()
        }}
        zIndexClassName="z-[70]"
      />

      <ConfirmDialog
        open={deleteOpen}
        title={deleting ? `Удалить «${deleting.name}»?` : 'Удалить категорию?'}
        description={
          deleting?.user_id === null
            ? 'Системная категория скроется из списка, а ваши операции из неё перенесутся в «Прочее» того же типа.'
            : 'Операции этой категории будут перенесены в «Прочее» того же типа.'
        }
        confirmLabel="Удалить"
        destructive
        busy={deleteBusy}
        zIndexClassName="z-[80]"
        onConfirm={() => void confirmDelete()}
        onCancel={closeDelete}
      />
    </BottomSheet>
  )
}
