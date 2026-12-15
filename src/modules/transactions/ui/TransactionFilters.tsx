import { cn } from '@/shared/lib/cn'
import type { TransactionFilter } from '../model/types'

const OPTIONS: ReadonlyArray<{ value: TransactionFilter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'unreviewed', label: 'Не разобранные' },
  { value: 'income', label: 'Приход' },
  { value: 'expense', label: 'Расход' },
]

interface TransactionFiltersProps {
  value: TransactionFilter
  onChange: (value: TransactionFilter) => void
}

export function TransactionFilters({ value, onChange }: TransactionFiltersProps) {
  return (
    <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            'h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-transform duration-150 active:scale-[0.97]',
            value === option.value ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-400',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
