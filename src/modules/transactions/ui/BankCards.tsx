/**
 * Карта файла:
 * - BankCards — горизонтальная лента карточек банков с балансом и фильтром.
 */

import { RollingNumber } from '@/components/ui/RollingNumber'
import type { DbBankId } from '@/shared/model/database'
import { bankShortLabel } from '@/shared/model/banks'
import { cn } from '@/shared/lib/cn'
import { balanceMaskClass } from '@/shared/ui/BalanceEyeButton'

interface BankCardsProps {
  banks: readonly DbBankId[]
  active: DbBankId | 'all'
  totalBalance: number | null
  balances: ReadonlyMap<DbBankId, number | null>
  hidden: boolean
  onSelect: (bank: DbBankId | 'all') => void
}

export function BankCards({
  banks,
  active,
  totalBalance,
  balances,
  hidden,
  onSelect,
}: BankCardsProps) {
  return (
    <div className="-mx-5 mt-4 overflow-x-auto overscroll-x-contain px-5 no-scrollbar">
      <div className="flex gap-2.5 pb-1" role="group" aria-label="Фильтр по банку">
        <button
          type="button"
          aria-pressed={active === 'all'}
          onClick={() => onSelect('all')}
          className={cn(
            'flex min-w-[118px] shrink-0 flex-col gap-1 rounded-2xl border px-3 py-2.5 text-left transition-transform duration-150 active:scale-[0.97]',
            active === 'all'
              ? 'border-emerald-400/60 bg-emerald-500/10'
              : 'border-zinc-800 bg-zinc-900',
          )}
        >
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Все банки
          </span>
          <span
            className={cn(
              'block truncate text-[14px] font-semibold tabular-nums text-zinc-100',
              hidden && balanceMaskClass(true),
            )}
          >
            {typeof totalBalance === 'number' ? (
              <RollingNumber
                value={totalBalance}
                decimals={2}
                trimZeroDecimals
                suffix=" сом"
                className="text-[14px] font-semibold text-zinc-100"
              />
            ) : (
              '—'
            )}
          </span>
        </button>

        {banks.map((bank) => {
          const value = balances.get(bank)
          const selected = active === bank
          return (
            <button
              key={bank}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(bank)}
              className={cn(
                'flex min-w-[118px] shrink-0 flex-col gap-1 rounded-2xl border px-3 py-2.5 text-left transition-transform duration-150 active:scale-[0.97]',
                selected
                  ? 'border-emerald-400/60 bg-emerald-500/10'
                  : 'border-zinc-800 bg-zinc-900',
              )}
            >
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    selected ? 'bg-emerald-400' : 'bg-zinc-600',
                  )}
                />
                {bankShortLabel(bank)}
              </span>
              <span
                className={cn(
                  'block truncate text-[14px] font-semibold tabular-nums text-zinc-100',
                  hidden && typeof value === 'number' && balanceMaskClass(true),
                )}
              >
                {typeof value === 'number' ? (
                  <RollingNumber
                    value={value}
                    decimals={2}
                    trimZeroDecimals
                    suffix=" сом"
                    className="text-[14px] font-semibold text-zinc-100"
                  />
                ) : (
                  '—'
                )}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
