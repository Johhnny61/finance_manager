import { Plus } from 'lucide-react'
import { cn } from '@/shared/lib/cn'
import type { MoneyKind } from '@/shared/model/database'
import type { Category } from '../model/types'
import { filterCategoriesByType } from '../api/categoryService'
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

  return (
    <div className="grid grid-cols-4 gap-2">
      {visible.map((category) => {
        const selected = category.id === value
        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onChange(category.id)}
            className={cn(
              'flex flex-col items-center gap-2 rounded-2xl px-1 py-3 text-center transition-transform duration-150 active:scale-[0.97]',
              selected ? 'bg-zinc-800' : 'bg-transparent',
            )}
          >
            <CategoryIcon name={category.icon} color={category.color} />
            <span className="line-clamp-2 text-[11px] font-medium text-zinc-300">{category.name}</span>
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
    </div>
  )
}
