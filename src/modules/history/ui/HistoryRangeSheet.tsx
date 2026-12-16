/**
 * Карта файла:
 * - HistoryRangeSheet — шторка выбора даты/диапазона для журнала операций
 */

import { useMemo, useState } from 'react'
import {
  formatPeriodRangeLabel,
  localDateKeyToDate,
  shiftDateKey,
  toLocalDateKey,
} from '@/shared/lib/formatters'
import { usePresence } from '@/shared/lib/usePresence'
import { BottomSheet } from '@/shared/ui/BottomSheet'
import { Button } from '@/shared/ui/Button'
import { cn } from '@/shared/lib/cn'
import type { DateRange } from '../model/types'

type PresetId = 'today' | 'yesterday' | 'week' | 'month'

interface RangePreset {
  id: PresetId
  label: string
  from: string
  to: string
}

interface HistoryRangeSheetProps {
  open: boolean
  activeRange: DateRange | null
  onApply: (range: DateRange) => void
  onReset: () => void
  onClose: () => void
}

export function HistoryRangeSheet(props: HistoryRangeSheetProps) {
  const present = usePresence(props.open)

  if (!present) {
    return null
  }

  return <HistoryRangeSheetContent {...props} />
}

function HistoryRangeSheetContent({
  open,
  activeRange,
  onApply,
  onReset,
  onClose,
}: HistoryRangeSheetProps) {
  const todayKey = useMemo(() => toLocalDateKey(new Date()), [])
  const [draftFrom, setDraftFrom] = useState(() => activeRange?.from ?? '')
  const [draftTo, setDraftTo] = useState(() => activeRange?.to ?? '')

  const presets = useMemo<RangePreset[]>(() => {
    const todayDate = localDateKeyToDate(todayKey)
    const monthStart = todayDate
      ? toLocalDateKey(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1))
      : todayKey
    const yesterday = shiftDateKey(todayKey, -1)

    return [
      { id: 'today', label: 'Сегодня', from: todayKey, to: todayKey },
      { id: 'yesterday', label: 'Вчера', from: yesterday, to: yesterday },
      { id: 'week', label: '7 дней', from: shiftDateKey(todayKey, -6), to: todayKey },
      { id: 'month', label: 'Этот месяц', from: monthStart, to: todayKey },
    ]
  }, [todayKey])

  const changeFrom = (value: string) => {
    setDraftFrom(value)
    setDraftTo((current) => (current && value && value > current ? value : current))
  }

  const changeTo = (value: string) => {
    setDraftTo(value)
    setDraftFrom((current) => (current && value && value < current ? value : current))
  }

  const apply = () => {
    let from = draftFrom.trim()
    let to = draftTo.trim()
    if (!from && !to) {
      return
    }
    if (!from) {
      from = to
    }
    if (!to) {
      to = from
    }
    if (from > to) {
      const swap = from
      from = to
      to = swap
    }
    onApply({ from, to })
  }

  const preview =
    draftFrom || draftTo
      ? formatPeriodRangeLabel(
          draftFrom && draftTo && draftFrom > draftTo ? draftTo : draftFrom || draftTo,
          draftFrom && draftTo && draftFrom > draftTo ? draftFrom : draftTo || draftFrom,
        )
      : 'Выберите дату или диапазон'

  return (
    <BottomSheet open={open} title="Выбор даты" onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        {presets.map((preset) => {
          const active = draftFrom === preset.from && draftTo === preset.to
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setDraftFrom(preset.from)
                setDraftTo(preset.to)
              }}
              className={cn(
                'h-9 rounded-full px-3.5 text-[13px] font-semibold transition-transform duration-150 active:scale-[0.97]',
                active ? 'bg-white text-black' : 'bg-zinc-800 text-zinc-300',
              )}
            >
              {preset.label}
            </button>
          )
        })}
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 rounded-3xl bg-black/25 p-3">
        <label className="block min-w-0">
          <span className="mb-1.5 block px-1 text-[12px] font-medium text-zinc-500">С</span>
          <span className="block min-w-0 overflow-hidden rounded-2xl bg-zinc-800">
            <input
              type="date"
              value={draftFrom}
              onChange={(event) => changeFrom(event.target.value)}
              aria-label="Дата с"
              className="box-border h-12 w-full min-w-0 max-w-full appearance-none bg-transparent px-3 text-[15px] tabular-nums text-white outline-none"
              style={{ colorScheme: 'dark' }}
            />
          </span>
        </label>
        <label className="block min-w-0">
          <span className="mb-1.5 block px-1 text-[12px] font-medium text-zinc-500">По</span>
          <span className="block min-w-0 overflow-hidden rounded-2xl bg-zinc-800">
            <input
              type="date"
              value={draftTo}
              onChange={(event) => changeTo(event.target.value)}
              aria-label="Дата по"
              className="box-border h-12 w-full min-w-0 max-w-full appearance-none bg-transparent px-3 text-[15px] tabular-nums text-white outline-none"
              style={{ colorScheme: 'dark' }}
            />
          </span>
        </label>
      </div>

      <p className="mt-3 px-1 text-[12px] text-zinc-500">
        {preview}. Даты включаются полностью; одна дата — это один день.
      </p>

      <div className="mt-5 space-y-2">
        <Button onClick={apply} disabled={!draftFrom.trim() && !draftTo.trim()}>
          Применить
        </Button>
        <Button variant="secondary" onClick={onReset}>
          Сбросить
        </Button>
      </div>
    </BottomSheet>
  )
}
