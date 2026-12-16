/**
 * Карта файла:
 * - ItemCard — позиция чека в режиме Б: тап выбирает блюдо,
 *   ручка GripVertical запускает drag & drop, кнопка разбивает qty > 1
 */

import { GripVertical, Scissors } from 'lucide-react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { ReceiptItem } from '../model/types'
import { formatQty } from '../lib/format'

interface ItemCardProps {
  item: ReceiptItem
  assignedNames: string[]
  isSelected: boolean
  onSelect: () => void
  onGripPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onSplit: () => void
  onClear: () => void
}

export function ItemCard({
  item,
  assignedNames,
  isSelected,
  onSelect,
  onGripPointerDown,
  onSplit,
  onClear,
}: ItemCardProps) {
  const isAssigned = assignedNames.length > 0

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) {
          return
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'select-none rounded-3xl border bg-zinc-900 p-3.5 transition-[border-color,box-shadow] duration-150',
        isSelected
          ? 'border-emerald-400 ring-2 ring-emerald-400/40'
          : isAssigned
            ? 'border-transparent'
            : 'border-amber-400/25',
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-label={`Перетащить «${item.name}» на человека`}
          onPointerDown={onGripPointerDown}
          onClick={(event) => event.stopPropagation()}
          className="mt-0.5 flex h-10 w-10 shrink-0 touch-none items-center justify-center rounded-2xl bg-zinc-800 text-zinc-500 transition-colors active:text-white"
        >
          <GripVertical size={18} />
        </button>

        <div className="min-w-0 flex-1">
          <p className="break-words text-[15px] font-semibold leading-snug">
            {item.name}
          </p>
          <p className="mt-0.5 text-[12px] tabular-nums text-zinc-500">
            {formatQty(item.qty)} × {formatKgsPlain(item.unit_price)}
          </p>
        </div>

        <span className="shrink-0 text-[16px] font-bold tabular-nums">
          {formatKgsPlain(item.total_price)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p
          className={cn(
            'min-w-0 break-words text-[12px]',
            isAssigned ? 'text-emerald-400' : 'text-amber-300',
          )}
        >
          {isAssigned ? assignedNames.join(', ') : 'Не распределено'}
        </p>

        <div className="flex shrink-0 items-center gap-1.5">
          {item.qty > 1 ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onSplit()
              }}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-zinc-800 px-3 text-[12px] font-semibold text-zinc-300 transition-colors active:text-white"
            >
              <Scissors size={13} />
              Разбить по 1 шт.
            </button>
          ) : null}

          {isAssigned ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onClear()
              }}
              className="flex h-10 items-center rounded-xl bg-zinc-800 px-3 text-[12px] font-semibold text-zinc-400 transition-colors active:text-red-300"
            >
              Снять
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
