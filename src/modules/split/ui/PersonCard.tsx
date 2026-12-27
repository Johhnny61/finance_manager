/**
 * Карта файла:
 * - PersonCard — карточка участника режима Б: имя, назначенные позиции,
 *   сумма к оплате с сервисным сбором, QR и удаление
 * - data-person-id используется drag & drop для поиска цели
 */

import { Check, QrCode, Trash2, X } from 'lucide-react'
import { formatKgsPlain } from '@/shared/lib/formatters'
import { cn } from '@/shared/lib/cn'
import type { SplitPerson } from '../model/types'

interface AssignedItem {
  id: string
  name: string
}

interface PersonCardProps {
  person: SplitPerson
  due: number
  assignedItems: AssignedItem[]
  isDropTarget: boolean
  isSelectable: boolean
  qrShown?: boolean
  onTap: () => void
  onRemove: () => void
  onRemoveItem: (itemId: string) => void
  onShowQr: () => void
}

export function PersonCard({
  person,
  due,
  assignedItems,
  isDropTarget,
  isSelectable,
  qrShown = false,
  onTap,
  onRemove,
  onRemoveItem,
  onShowQr,
}: PersonCardProps) {
  return (
    <section
      data-person-id={person.id}
      onClick={onTap}
      className={cn(
        'rounded-3xl border bg-zinc-900 p-4 transition-[border-color,box-shadow,background-color] duration-150',
        isDropTarget
          ? 'border-sky-400 bg-sky-500/10 ring-2 ring-sky-400/40'
          : isSelectable
            ? 'cursor-pointer border-emerald-400/40 ring-2 ring-emerald-400/20'
            : 'border-transparent',
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onTap()
          }}
          className="min-w-0 flex-1 text-left"
          aria-label={`${person.name}: выбрать для назначения блюда`}
        >
          <p className="truncate text-[16px] font-semibold leading-tight">
            {person.name}
          </p>
          <p className="mt-0.5 text-[12px] text-zinc-500">
            {assignedItems.length > 0
              ? `${assignedItems.length} поз.`
              : 'Ничего не выбрано'}
          </p>
        </button>

        {isDropTarget ? (
          <span className="shrink-0 rounded-full bg-sky-400/15 px-2 py-1 text-[10px] font-semibold text-sky-300">
            Отпустите
          </span>
        ) : null}

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onRemove()
          }}
          aria-label={`Удалить ${person.name}`}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-zinc-500 transition-colors active:text-red-400"
        >
          <Trash2 size={16} />
        </button>
      </div>

      <div className="mt-2 flex items-baseline justify-between gap-3">
        <span className="text-[12px] text-zinc-500">К оплате</span>
        <span className="text-[20px] font-bold tabular-nums">{formatKgsPlain(due)}</span>
      </div>

      {assignedItems.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {assignedItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onRemoveItem(item.id)
              }}
              aria-label={`Убрать ${item.name} у ${person.name}`}
              className="flex min-h-9 max-w-full items-center gap-1 rounded-full bg-zinc-800 px-3 py-1.5 text-[11px] text-zinc-300 transition-colors active:text-red-300"
            >
              <span className="min-w-0 truncate">{item.name}</span>
              <X size={12} className="shrink-0" />
            </button>
          ))}
        </div>
      ) : null}

      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onShowQr()
        }}
        disabled={due <= 0}
        className={cn(
          'mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold transition-transform duration-150 active:scale-[0.98] disabled:opacity-30',
          qrShown ? 'bg-zinc-800 text-zinc-100' : 'bg-white text-black',
        )}
      >
        {qrShown ? (
          <>
            <Check size={16} className="text-emerald-400" />
            QR показан · Показать снова
          </>
        ) : (
          <>
            <QrCode size={16} />
            QR на оплату
          </>
        )}
      </button>
    </section>
  )
}
