/**
 * Карта файла:
 * - PersonCard — карточка участника режима Б: имя, назначенные позиции,
 *   сумма с копированием по тапу, QR, шаринг QR, статус «Оплатил» и запись в долги
 * - data-person-id используется drag & drop для поиска цели
 */

import {
  Check,
  CheckCircle2,
  Circle,
  Loader2,
  QrCode,
  Share2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react'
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
  paid?: boolean
  copied?: boolean
  debtSaved?: boolean
  sharingQr?: boolean
  savingDebt?: boolean
  onTap: () => void
  onRemove: () => void
  onRemoveItem: (itemId: string) => void
  onShowQr: () => void
  onCopyAmount?: () => void
  onTogglePaid?: () => void
  onShareQr?: () => void
  onSaveDebt?: () => void
}

export function PersonCard({
  person,
  due,
  assignedItems,
  isDropTarget,
  isSelectable,
  qrShown = false,
  paid = false,
  copied = false,
  debtSaved = false,
  sharingQr = false,
  savingDebt = false,
  onTap,
  onRemove,
  onRemoveItem,
  onShowQr,
  onCopyAmount,
  onTogglePaid,
  onShareQr,
  onSaveDebt,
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
            : paid
              ? 'border-emerald-500/35'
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
            {paid ? ' · оплачено' : ''}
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
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onCopyAmount?.()
          }}
          disabled={due <= 0 || !onCopyAmount}
          title="Нажмите, чтобы скопировать сумму"
          className="text-right text-[20px] font-bold tabular-nums text-white transition-opacity active:opacity-60 disabled:opacity-60"
        >
          {copied ? (
            <span className="text-[14px] font-semibold text-emerald-400">Скопировано</span>
          ) : (
            formatKgsPlain(due)
          )}
        </button>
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

      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onShowQr()
          }}
          disabled={due <= 0}
          className={cn(
            'flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold transition-transform duration-150 active:scale-[0.98] disabled:opacity-30',
            qrShown ? 'bg-zinc-800 text-zinc-100' : 'bg-white text-black',
          )}
        >
          {qrShown ? (
            <>
              <Check size={16} className="text-emerald-400" />
              QR показан
            </>
          ) : (
            <>
              <QrCode size={16} />
              QR на оплату
            </>
          )}
        </button>

        {onShareQr ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onShareQr()
            }}
            disabled={due <= 0 || sharingQr}
            aria-label={`Поделиться QR для ${person.name}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-zinc-200 transition-transform duration-150 active:scale-[0.95] disabled:opacity-30"
          >
            {sharingQr ? <Loader2 size={16} className="animate-spin" /> : <Share2 size={16} />}
          </button>
        ) : null}
      </div>

      {onTogglePaid || onSaveDebt ? (
        <div className="mt-2 grid grid-cols-2 gap-2">
          {onTogglePaid ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onTogglePaid()
              }}
              disabled={due <= 0}
              className={cn(
                'flex h-9 items-center justify-center gap-1.5 rounded-xl text-[12px] font-semibold transition-transform duration-150 active:scale-[0.97] disabled:opacity-30',
                paid ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800/70 text-zinc-300',
              )}
            >
              {paid ? <CheckCircle2 size={14} /> : <Circle size={14} />}
              {paid ? 'Оплачено' : 'Оплатил'}
            </button>
          ) : null}

          {onSaveDebt ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onSaveDebt()
              }}
              disabled={due <= 0 || debtSaved || savingDebt}
              className={cn(
                'flex h-9 items-center justify-center gap-1.5 rounded-xl text-[12px] font-semibold transition-transform duration-150 active:scale-[0.97] disabled:opacity-40',
                debtSaved ? 'bg-emerald-500/15 text-emerald-300' : 'bg-zinc-800/70 text-zinc-300',
              )}
            >
              {savingDebt ? (
                <Loader2 size={14} className="animate-spin" />
              ) : debtSaved ? (
                <Check size={14} />
              ) : (
                <UserPlus size={14} />
              )}
              {debtSaved ? 'В долгах' : 'В долг'}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
