/**
 * Карта файла:
 * - BankFilters — горизонтальный фильтр операций по банку.
 */

import type { DbBankId } from '@/shared/model/database'
import { bankShortLabel } from '@/shared/model/banks'
import { cn } from '@/shared/lib/cn'

export const DEFAULT_BANK_FILTERS: readonly DbBankId[] = [
  'mbank',
  'bakai',
  'simbank',
  'optima',
]

interface BankFiltersProps {
  value: DbBankId | 'all'
  onChange: (value: DbBankId | 'all') => void
  banks?: readonly DbBankId[]
}

export function BankFilters({
  value,
  onChange,
  banks = DEFAULT_BANK_FILTERS,
}: BankFiltersProps) {
  return (
    <div className="-mx-5 overflow-x-auto overscroll-x-contain px-5 no-scrollbar">
      <div className="flex gap-2" role="group" aria-label="Фильтр по банку">
        <button
          type="button"
          aria-pressed={value === 'all'}
          onClick={() => onChange('all')}
          className={cn(
            'h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-transform duration-150 active:scale-[0.97]',
            value === 'all' ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-400',
          )}
        >
          Все
        </button>
        {banks.map((bank) => (
          <button
            key={bank}
            type="button"
            aria-pressed={value === bank}
            onClick={() => onChange(bank)}
            className={cn(
              'h-9 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-transform duration-150 active:scale-[0.97]',
              value === bank ? 'bg-white text-black' : 'bg-zinc-900 text-zinc-400',
            )}
          >
            {bankShortLabel(bank)}
          </button>
        ))}
      </div>
    </div>
  )
}
