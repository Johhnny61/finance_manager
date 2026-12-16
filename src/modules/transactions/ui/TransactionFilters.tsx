import { cn } from '@/shared/lib/cn'
import type { TransactionFilter } from '../model/types'

const OPTIONS: ReadonlyArray<{ value: TransactionFilter; label: string }> = [
  { value: 'all', label: 'Все' },
  { value: 'expense', label: 'Расходы' },
  { value: 'income', label: 'Приходы' },
  { value: 'unreviewed', label: 'Не разобрано' },
]

interface TransactionFiltersProps {
  value: TransactionFilter
  onChange: (value: TransactionFilter) => void
}

export function TransactionFilters({ value, onChange }: TransactionFiltersProps) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Фильтр операций">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'h-9 rounded-full px-4 text-[14px] font-semibold transition-transform duration-150 active:scale-[0.97]',
            value === option.value ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-400',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
