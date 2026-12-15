/**
 * Карта файла:
 * - WheelColumn — вертикальный iOS-барабан со scroll-snap и 3D-поворотом
 * - WheelDatePicker — выбор даты (день, месяц, год) тремя барабанами
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/shared/lib/cn'

const ITEM_HEIGHT = 40
const VISIBLE_ITEMS = 5
const CONTAINER_HEIGHT = ITEM_HEIGHT * VISIBLE_ITEMS
const PADDING = (CONTAINER_HEIGHT - ITEM_HEIGHT) / 2
const LOOP_COPIES = 5
const LOOP_CENTER_COPY = 2
const LOOP_LOWER_BOUND = 1
const LOOP_UPPER_BOUND = 3.5

export interface DateParts {
  year: number
  month: number
  day: number
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate()
}

export function datePartsFromDate(date: Date): DateParts {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  }
}

export function datePartsToKey(parts: DateParts): string {
  const month = String(parts.month).padStart(2, '0')
  const day = String(parts.day).padStart(2, '0')
  return `${parts.year}-${month}-${day}`
}

interface WheelOption {
  value: string
  label: string
}

interface WheelColumnProps {
  options: WheelOption[]
  value: string
  onChange: (value: string) => void
  ariaLabel: string
  className?: string
}

function WheelColumn({ options, value, onChange, ariaLabel, className }: WheelColumnProps) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const lastEmittedRef = useRef<string | null>(null)
  const programmaticRef = useRef(false)
  const programmaticTimerRef = useRef<number | null>(null)

  const optionCount = options.length
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )

  const [scrollPos, setScrollPos] = useState(
    () => (optionCount > 0 ? LOOP_CENTER_COPY * optionCount + selectedIndex : 0),
  )

  const loopedOptions = useMemo(() => {
    if (optionCount === 0) {
      return []
    }

    const rows: Array<{ key: string; option: WheelOption }> = []
    for (let copy = 0; copy < LOOP_COPIES; copy += 1) {
      for (let index = 0; index < optionCount; index += 1) {
        const option = options[index]
        if (option) {
          rows.push({ key: `${copy}:${option.value}`, option })
        }
      }
    }
    return rows
  }, [optionCount, options])

  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el || optionCount === 0) {
      return
    }

    // Значение изменилось из-за нашего же скролла — позицию не трогаем,
    // иначе барабан будет прыгать на центральный цикл при каждом движении.
    if (lastEmittedRef.current === value) {
      lastEmittedRef.current = null
      return
    }

    const index = Math.max(
      0,
      options.findIndex((option) => option.value === value),
    )
    const targetIndex = LOOP_CENTER_COPY * optionCount + index
    const target = targetIndex * ITEM_HEIGHT
    setScrollPos(targetIndex)
    if (Math.abs(el.scrollTop - target) > 0.5) {
      el.scrollTop = target
    }
  }, [optionCount, options, value])

  useEffect(() => {
    return () => {
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current)
      }
    }
  }, [])

  const handleScroll = () => {
    const el = scrollerRef.current
    if (!el || optionCount === 0) {
      return
    }

    const rawPosition = el.scrollTop / ITEM_HEIGHT
    let position = rawPosition
    const lowerBound = LOOP_LOWER_BOUND * optionCount
    const upperBound = LOOP_UPPER_BOUND * optionCount

    // Бесшовный переход между копиями: сдвигаем на целое число длин списка
    // без smooth-анимации. Рисунок и выбранное значение при этом не меняются.
    if (position < lowerBound) {
      const shifts = Math.ceil((lowerBound - position) / optionCount)
      position += shifts * optionCount
      el.scrollTop = position * ITEM_HEIGHT
    } else if (position > upperBound) {
      const shifts = Math.ceil((position - upperBound) / optionCount)
      position -= shifts * optionCount
      el.scrollTop = position * ITEM_HEIGHT
    }

    setScrollPos(position)

    if (programmaticRef.current) {
      return
    }

    const rounded = Math.round(position)
    const index = ((rounded % optionCount) + optionCount) % optionCount
    const option = options[index]
    if (option && option.value !== value) {
      lastEmittedRef.current = option.value
      onChange(option.value)
    }
  }

  const selectOption = (option: WheelOption, index: number) => {
    const el = scrollerRef.current
    if (!el) {
      return
    }

    if (programmaticTimerRef.current !== null) {
      window.clearTimeout(programmaticTimerRef.current)
      programmaticTimerRef.current = null
    }

    const target = index * ITEM_HEIGHT
    if (option.value === value) {
      el.scrollTo({ top: target, behavior: 'smooth' })
      return
    }

    lastEmittedRef.current = option.value
    programmaticRef.current = true
    programmaticTimerRef.current = window.setTimeout(() => {
      programmaticRef.current = false
      programmaticTimerRef.current = null
    }, 500)

    onChange(option.value)
    el.scrollTo({ top: target, behavior: 'smooth' })
  }

  return (
    <div
      ref={scrollerRef}
      role="group"
      aria-label={ariaLabel}
      onScroll={handleScroll}
      className={cn(
        'no-scrollbar w-full snap-y snap-mandatory overflow-y-auto overscroll-contain',
        className,
      )}
      style={{
        height: CONTAINER_HEIGHT,
        paddingTop: PADDING,
        paddingBottom: PADDING,
        scrollSnapType: 'y mandatory',
        overscrollBehavior: 'contain',
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
      }}
    >
      {loopedOptions.map((row, index) => {
        const offset = Math.max(-2.5, Math.min(2.5, index - scrollPos))
        const active = Math.abs(index - scrollPos) < 0.5
        const opacity = Math.max(0.14, 1 - Math.abs(offset) * 0.27)
        const scale = Math.max(0.78, 1 - Math.abs(offset) * 0.07)

        return (
          <button
            key={row.key}
            type="button"
            tabIndex={-1}
            aria-pressed={active}
            onClick={() => selectOption(row.option, index)}
            className={cn(
              'flex w-full snap-center items-center justify-center text-[17px] font-medium tabular-nums transition-colors duration-150',
              active ? 'text-white' : 'text-zinc-400',
            )}
            style={{
              height: ITEM_HEIGHT,
              opacity,
              transform: `perspective(600px) rotateX(${offset * -22}deg) scale(${scale})`,
              willChange: 'transform, opacity',
            }}
          >
            {row.option.label}
          </button>
        )
      })}
    </div>
  )
}

const MONTH_OPTIONS: WheelOption[] = [
  { value: '1', label: 'Янв' },
  { value: '2', label: 'Фев' },
  { value: '3', label: 'Мар' },
  { value: '4', label: 'Апр' },
  { value: '5', label: 'Май' },
  { value: '6', label: 'Июн' },
  { value: '7', label: 'Июл' },
  { value: '8', label: 'Авг' },
  { value: '9', label: 'Сен' },
  { value: '10', label: 'Окт' },
  { value: '11', label: 'Ноя' },
  { value: '12', label: 'Дек' },
]

interface WheelDatePickerProps {
  value: DateParts
  onChange: (next: DateParts) => void
}

export function WheelDatePicker({ value, onChange }: WheelDatePickerProps) {
  const todayYear = useMemo(() => new Date().getFullYear(), [])

  const dayOptions = useMemo(
    () =>
      Array.from({ length: daysInMonth(value.year, value.month) }, (_, index) => {
        const day = index + 1
        return { value: String(day), label: String(day) }
      }),
    [value.month, value.year],
  )

  const yearOptions = useMemo(() => {
    const minYear = Math.min(todayYear - 5, value.year)
    const maxYear = Math.max(todayYear + 1, value.year)
    return Array.from({ length: maxYear - minYear + 1 }, (_, index) => {
      const year = minYear + index
      return { value: String(year), label: String(year) }
    })
  }, [todayYear, value.year])

  const update = (patch: Partial<DateParts>) => {
    const next = { ...value, ...patch }
    const maxDay = daysInMonth(next.year, next.month)
    onChange({ ...next, day: Math.min(next.day, maxDay) })
  }

  return (
    <div className="relative select-none">
      <div className="pointer-events-none absolute inset-x-0 top-1/2 z-0 h-10 -translate-y-1/2 rounded-2xl border border-white/5 bg-zinc-800/80" />
      <div
        className="relative z-10 grid grid-cols-[0.9fr_1.2fr_1.2fr]"
        style={{
          maskImage:
            'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, black 18%, black 82%, transparent 100%)',
        }}
      >
        <WheelColumn
          ariaLabel="День"
          options={dayOptions}
          value={String(value.day)}
          onChange={(next) => update({ day: Number(next) })}
        />
        <WheelColumn
          ariaLabel="Месяц"
          options={MONTH_OPTIONS}
          value={String(value.month)}
          onChange={(next) => update({ month: Number(next) })}
        />
        <WheelColumn
          ariaLabel="Год"
          options={yearOptions}
          value={String(value.year)}
          onChange={(next) => update({ year: Number(next) })}
        />
      </div>
    </div>
  )
}
