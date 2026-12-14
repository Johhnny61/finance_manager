import { cn } from '@/shared/lib/cn'
import type { MoneyKind } from '@/shared/model/database'
import type { Category } from '../model/types'
import { CategoryIcon } from './CategoryIcon'

interface CategoryPickerProps {
  categories: Category[]
  kind: MoneyKind
  value: string | null
  onChange: (categoryId: string | null) => void
}

export function CategoryPicker({ categories, kind, value, onChange }: CategoryPickerProps) {
  const visible = categories.filter((category) => category.kind === kind)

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
              'flex flex-col items-center gap-2 rounded-2xl px-1 py-3 text-center transition',
              selected ? 'bg-zinc-800' : 'bg-transparent',
            )}
          >
            <CategoryIcon name={category.icon} color={category.color} />
            <span className="line-clamp-2 text-[11px] font-medium text-zinc-300">{category.name}</span>
          </button>
        )
      })}
    </div>
  )
}
