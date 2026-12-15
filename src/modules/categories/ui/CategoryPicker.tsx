import { Plus, Settings2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/shared/lib/cn'
import type { MoneyKind } from '@/shared/model/database'
import type { Category } from '../model/types'
import { filterCategoriesByType } from '../api/categoryService'
import { CategoriesSheet } from './CategoriesSheet'
import { CategoryIcon } from './CategoryIcon'

interface CategoryPickerProps {
  categories: Category[]
  kind: MoneyKind
  value: string | null
  onChange: (categoryId: string | null) => void
  onCreate?: () => void
}

export function CategoryPicker({
  categories,
  kind,
  value,
  onChange,
  onCreate,
}: CategoryPickerProps) {
  const visible = filterCategoriesByType(categories, kind)
  const [manageOpen, setManageOpen] = useState(false)
  const [manageKind, setManageKind] = useState<MoneyKind>(kind)
  const longPressTimerRef = useRef<number | null>(null)
  const longPressTriggeredRef = useRef(false)

  useEffect(() => {
    if (!manageOpen) {
      longPressTriggeredRef.current = false
    }
  }, [manageOpen])

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current)
      }
    }
  }, [])

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
  }

  const startLongPress = () => {
    clearLongPress()
    longPressTriggeredRef.current = false
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true
      longPressTimerRef.current = null
      setManageKind(kind)
      setManageOpen(true)
    }, 500)
  }

  const openManager = () => {
    setManageKind(kind)
    setManageOpen(true)
  }

  const handleSelect = (categoryId: string) => {
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false
      return
    }
    onChange(categoryId)
  }

  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        {visible.map((category) => {
          const selected = category.id === value
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => handleSelect(category.id)}
              onPointerDown={startLongPress}
              onPointerUp={clearLongPress}
              onPointerCancel={clearLongPress}
              onPointerLeave={clearLongPress}
              onContextMenu={(event) => event.preventDefault()}
              className={cn(
                'flex select-none flex-col items-center gap-2 rounded-2xl px-1 py-3 text-center transition-transform duration-150 active:scale-[0.97]',
                selected ? 'bg-zinc-800' : 'bg-transparent',
              )}
            >
              <CategoryIcon name={category.icon} color={category.color} />
              <span className="line-clamp-2 text-[11px] font-medium text-zinc-300">
                {category.name}
              </span>
            </button>
          )
        })}
        {onCreate ? (
          <button
            type="button"
            onClick={onCreate}
            className="flex flex-col items-center gap-2 rounded-2xl px-1 py-3 text-center transition-transform duration-150 active:scale-[0.97]"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-dashed border-zinc-600 text-zinc-400">
              <Plus size={18} strokeWidth={2.2} />
            </span>
            <span className="text-[11px] font-medium text-zinc-400">Новая</span>
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Управление категориями"
          onClick={openManager}
          className="flex flex-col items-center gap-2 rounded-2xl px-1 py-3 text-center transition-transform duration-150 active:scale-[0.97]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-dashed border-zinc-600 text-zinc-400">
            <Settings2 size={18} strokeWidth={2.2} />
          </span>
          <span className="text-[11px] font-medium text-zinc-400">Управлять</span>
        </button>
      </div>

      <CategoriesSheet
        open={manageOpen}
        initialKind={manageKind}
        onClose={() => setManageOpen(false)}
      />
    </>
  )
}
