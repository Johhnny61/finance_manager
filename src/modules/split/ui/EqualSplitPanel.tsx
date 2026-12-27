/**
 * Карта файла:
 * - EqualSplitPanel — режим А «Поровну на всех»: степпер людей,
 *   редактируемые имена, точные доли и QR на каждого
 */

import { Check, Minus, Plus, QrCode, Users } from 'lucide-react'
import { useState } from 'react'
import { triggerHaptic } from '@/lib/haptics'
import { cn } from '@/shared/lib/cn'
import { formatKgsPlain } from '@/shared/lib/formatters'
import type { Receipt } from '../model/types'
import { equalSplitTotal, splitEqually } from '../lib/calc'

interface EqualSplitPanelProps {
  receipt: Receipt
  onShowQr: (amount: number, comment?: string) => void
}

const MAX_PEOPLE = 20

export function EqualSplitPanel({ receipt, onShowQr }: EqualSplitPanelProps) {
  const [names, setNames] = useState<string[]>(['Гость 1', 'Гость 2'])
  const [shownIndexes, setShownIndexes] = useState<Set<number>>(() => new Set())

  const total = equalSplitTotal(receipt)
  const amounts = splitEqually(total, names.length)
  const restaurantLabel = receipt.restaurant_name?.trim() || 'обед'
  const average = total / Math.max(1, names.length)
  const hasRounding = new Set(amounts.map((amount) => amount.toFixed(2))).size > 1

  const changeCount = (delta: number) => {
    const nextCount = Math.min(MAX_PEOPLE, Math.max(1, names.length + delta))
    if (nextCount === names.length) {
      return
    }

    setNames((current) => {
      const next = current.slice(0, nextCount)
      while (next.length < nextCount) {
        next.push(`Гость ${next.length + 1}`)
      }
      return next
    })
    setShownIndexes((current) => {
      let changed = false
      const next = new Set<number>()
      for (const value of current) {
        if (value < nextCount) {
          next.add(value)
        } else {
          changed = true
        }
      }
      return changed ? next : current
    })
    triggerHaptic('selection')
  }

  const rename = (index: number, value: string) => {
    setNames((current) =>
      current.map((name, currentIndex) => (currentIndex === index ? value : name)),
    )
  }

  const showQr = (amount: number, index: number) => {
    if (amount <= 0) {
      return
    }
    const displayName = names[index]?.trim() || `Гость ${index + 1}`
    setShownIndexes((current) => {
      if (current.has(index)) {
        return current
      }
      const next = new Set(current)
      next.add(index)
      return next
    })
    triggerHaptic('light')
    onShowQr(amount, `Доля за ${restaurantLabel} — ${displayName}`)
  }

  return (
    <div className="space-y-3">
      <section className="rounded-3xl bg-zinc-900 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-zinc-500">Итого к делению</p>
            <p className="text-[24px] font-bold tracking-tight tabular-nums">
              {formatKgsPlain(total)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => changeCount(-1)}
              disabled={names.length <= 1}
              aria-label="Убрать человека"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-800 text-white transition-transform duration-150 active:scale-[0.95] disabled:opacity-30"
            >
              <Minus size={18} />
            </button>
            <span className="min-w-8 text-center text-[18px] font-bold tabular-nums">
              {names.length}
            </span>
            <button
              type="button"
              onClick={() => changeCount(1)}
              disabled={names.length >= MAX_PEOPLE}
              aria-label="Добавить человека"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-800 text-white transition-transform duration-150 active:scale-[0.95] disabled:opacity-30"
            >
              <Plus size={18} />
            </button>
          </div>
        </div>

        <p className="mt-2 flex items-center gap-1.5 text-[12px] text-zinc-500">
          <Users size={14} className="shrink-0" />
          Примерно {formatKgsPlain(average)} с человека
          {hasRounding ? ' · копейки распределены автоматически' : ''}
        </p>
      </section>

      <p className="px-1 text-[12px] leading-snug text-zinc-500">
        Имена можно изменить — они попадут в комментарий к QR.
      </p>

      {names.map((name, index) => {
        const amount = amounts[index] ?? 0
        const isShown = shownIndexes.has(index)

        return (
          <section key={index} className="rounded-3xl bg-zinc-900 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-zinc-800 text-[13px] font-bold text-zinc-400">
                {index + 1}
              </div>
              <input
                value={name}
                onChange={(event) => rename(index, event.target.value)}
                aria-label={`Имя участника ${index + 1}`}
                placeholder={`Гость ${index + 1}`}
                maxLength={60}
                className="h-10 min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-white outline-none placeholder:text-zinc-600"
              />
              <span className="shrink-0 text-[18px] font-bold tabular-nums">
                {formatKgsPlain(amount)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => showQr(amount, index)}
              disabled={amount <= 0}
              className={cn(
                'mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-[14px] font-semibold transition-transform duration-150 active:scale-[0.98] disabled:opacity-30',
                isShown ? 'bg-zinc-800 text-emerald-400' : 'bg-white text-black',
              )}
            >
              {isShown ? <Check size={16} /> : <QrCode size={16} />}
              {isShown ? 'QR показан · Показать снова' : 'Показать QR на эту сумму'}
            </button>
          </section>
        )
      })}
    </div>
  )
}
